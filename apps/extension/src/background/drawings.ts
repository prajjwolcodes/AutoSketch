// Getting drawings from the API for the content script (docs/specs/01-architecture.md "Background
// worker", spec 03 §6, spec 04 §4). The first time a word comes up, the background fetches every
// drawing of its category (`all=1`) and keeps them for the session. Each turn then gets one picked
// at random from those not used yet, so a category's 30 drawings all come up before any repeats. An
// icon word's few drawings have an order instead: a turn starts with the first, and "Draw another"
// goes through the rest (T9.2). For a rich drawing the pictures with a recipe come first, and the scene is
// composed here (docs/specs/11-scene-recipes.md §10). The cache is mirrored to chrome.storage.session
// because MV3 workers are stopped when idle, and is emptied as soon as the API has other data.
import {
  ICON_CATEGORY_PREFIX,
  normalizeWord,
  recipeFor,
  type AllDrawingsResponse,
  type DrawingResponse,
  type GetDrawingReply,
  type MatchVia,
  type QDDrawing,
  type Recipe,
  type SceneRequest,
  type SourceKind,
  type WordScenes,
} from "@autosketch/shared";
import { isDrawing, record } from "./check";
import type { DataVersion } from "./data-version";
import { composeTurnScene, readScenes } from "./scene";

/** The part of `chrome.storage.session` used here (and by the status store). */
export type SessionArea = {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};

/** Each cached category's drawings and credits, oldest first. Written when that list changes. */
export const CATEGORIES_KEY = "drawing-categories";
/** Which category each word resolved to, and which pictures were drawn already. Written every pick. */
export const PICKS_KEY = "drawing-picks";
/** The words' recipes, by normalized word, oldest first. Written when that list changes. */
export const SCENES_KEY = "drawing-scenes";
/** The version of the API's data that all of this is from (`DataVersion`). */
export const VERSION_KEY = "drawing-version";
/** Categories kept (about 10 KB each); the oldest goes first, with its words. */
export const CATEGORY_CACHE_LIMIT = 100;
/** Words kept, matched or not; the oldest goes first. */
export const WORD_CACHE_LIMIT = 500;
/** Words kept with their recipes (about 3 KB each); the oldest goes first. */
export const SCENE_CACHE_LIMIT = 100;
export const FETCH_TIMEOUT_MS = 10_000;

/** The reply texts for a failed API request; RESOLVE_WORDS uses the same (spec 07 §5). */
export const API_ERRORS = {
  unreachable: "Couldn't reach the AutoSketch server",
  busy: "The AutoSketch server is busy; try again in a minute",
  unexpected: "The AutoSketch server sent an unexpected answer",
  http: (status: number) => `The AutoSketch server answered HTTP ${status}`,
} as const;

/** Whether a word can be drawn, and from which source. */
export type Drawability = { drawable: boolean; source: SourceKind | null };

type NoMatch = Extract<DrawingResponse, { matched: false }>;
/** What a word resolved to. A no-match keeps its reason; the word is echoed from each request. */
type WordEntry =
  /** `rich`: it has recipes, in `Cache.scenes`. */
  { category: string; via: MatchVia; rich?: true } | { reason: NoMatch["reason"] };
/** A drawing with its own credit: an icon word's can come from different sets (spec 04 §4). */
type Credited = { drawing: QDDrawing; attribution: string };
type Category = {
  drawings: QDDrawing[];
  attribution: string;
  /** An icon word's further drawings, in the order "Draw another" goes through them. */
  others: Credited[];
  /** The pictures picked in the current round, by id. Quick, Draw! only. */
  used: string[];
  /** The last picture picked. */
  last: string | null;
};
type Cache = {
  version: string | null;
  categories: Map<string, Category>;
  words: Map<string, WordEntry>;
  scenes: Map<string, WordScenes>;
};
/** One of the pictures that a word can get. */
type Picture = Credited & {
  /** The drawing's id; for a scene without a drawing of the word, one of its own. */
  id: string;
  /** Null: an outline. */
  recipe: Recipe | null;
  /** The recipe's subject is `drawing`. Otherwise that is only what is drawn if the scene can't be. */
  isSubject: boolean;
  /** Lower ones first: with a recipe by hand, with one by rule, outlines (spec 11 §10). */
  tier: 0 | 1 | 2;
};

export type DrawingSourceOptions = {
  /** API base URL without a trailing slash (`resolveApiBase`). */
  base: string;
  session: SessionArea;
  /** The API's data now: another one than the cache is from empties it. */
  version: DataVersion;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Uniform source in [0, 1) for the pick. Default `Math.random`. */
  random?: () => number;
};

export type DrawingSource = {
  /**
   * `another`: a different drawing than the word got last, if it has one ("Draw another"). `scene`: a
   * rich drawing is wanted, for this canvas.
   */
  get(
    word: string,
    options?: { another?: boolean; scene?: SceneRequest },
  ): Promise<GetDrawingReply>;
  /** What the cache already knows about the word (by `normalizeWord`), without fetching; else null. */
  known(word: string): Promise<Drawability | null>;
};

export function createDrawingSource({
  base,
  session,
  version,
  fetch: fetchImpl = (input, init) => fetch(input, init),
  timeoutMs = FETCH_TIMEOUT_MS,
  random = Math.random,
}: DrawingSourceOptions): DrawingSource {
  /** Read from the mirror once, on first use; requests made meanwhile share the read. */
  let cache: Promise<Cache> | null = null;

  /** The cache, emptied first if the API's data has changed since. */
  async function currentCache(): Promise<Cache> {
    const [known, current] = await Promise.all([
      (cache ??= readMirror(session)),
      version.current(),
    ]);
    if (current === null || current === known.version) return known;
    known.version = current;
    known.categories.clear();
    known.words.clear();
    known.scenes.clear();
    await session
      .set({
        [VERSION_KEY]: current,
        [CATEGORIES_KEY]: {},
        [SCENES_KEY]: {},
        [PICKS_KEY]: { words: {}, picks: {} },
      })
      .catch(() => {});
    return known;
  }

  async function fetchAll(word: string): Promise<AllDrawingsResponse | { error: string }> {
    let response: Response;
    try {
      const url = `${base}/api/v1/drawing?word=${encodeURIComponent(word)}&all=1&scene=1`;
      // `no-cache`: never the browser's own copy, which may be from before the data changed.
      const signal = AbortSignal.timeout(timeoutMs);
      response = await fetchImpl(url, { signal, cache: "no-cache" });
    } catch {
      return { error: API_ERRORS.unreachable };
    }
    // 400 means the word is empty or over 64 characters: no category can match it.
    if (response.status === 400) return { matched: false, word, reason: "no-category" };
    if (response.status === 429) return { error: API_ERRORS.busy };
    if (!response.ok) return { error: API_ERRORS.http(response.status) };
    const body: unknown = await response.json().catch(() => null);
    return isAllDrawingsResponse(body) ? body : { error: API_ERRORS.unexpected };
  }

  /** Spec 03 §6. In Quick, Draw!'s rounds "another" is simply the next pick. */
  function pick(
    category: Category,
    pictures: readonly Picture[],
    ordered: boolean,
    another: boolean,
  ): Picture {
    const { last } = category;
    let picked: Picture | undefined;
    if (ordered) {
      const at = pictures.findIndex(({ id }) => id === last);
      picked = pictures[another && at !== -1 ? (at + 1) % pictures.length : 0];
    } else {
      let left = pictures.filter(({ id }) => !category.used.includes(id));
      if (left.length === 0) {
        // A new round, for this word's pictures.
        category.used = category.used.filter(
          (id) => !pictures.some((picture) => picture.id === id),
        );
        left = [...pictures];
      }
      // Only at a round's start can the picture just drawn be among them. It isn't the first again.
      const isLast = ({ id }: Picture) => id === last;
      const first = firstTier(left);
      const choices = first.every(isLast) ? firstTier(left.filter((p) => !isLast(p))) : first;
      const from = choices.length === 0 ? first : choices;
      let i = Math.floor(random() * from.length);
      if (from[i]?.id === last) i = (i + 1) % from.length;
      picked = from[i];
    }
    if (picked === undefined) throw new Error("drawing cache: a word without pictures");
    if (!ordered) category.used.push(picked.id);
    category.last = picked.id;
    return picked;
  }

  /** Adds a fetched category; drops the oldest beyond the limit, and the words that led to it. */
  function addCategory(known: Cache, reply: Extract<AllDrawingsResponse, { matched: true }>): void {
    known.categories.set(reply.category, {
      drawings: reply.drawings,
      attribution: reply.attribution,
      others: (reply.others ?? []).map(({ drawing, attribution }) => ({ drawing, attribution })),
      used: [],
      last: null,
    });
    while (known.categories.size > CATEGORY_CACHE_LIMIT) {
      const oldest = first(known.categories);
      known.categories.delete(oldest);
      for (const [word, entry] of known.words) {
        if ("category" in entry && entry.category === oldest) forgetWord(known, word);
      }
    }
  }

  function forgetWord({ words, scenes }: Cache, word: string): void {
    words.delete(word);
    scenes.delete(word);
  }

  function saveScenes({ scenes }: Cache): Promise<void> {
    return session.set({ [SCENES_KEY]: Object.fromEntries(scenes) }).catch(() => {});
  }

  function saveCategories({ categories }: Cache): Promise<void> {
    const items = Object.fromEntries(
      [...categories].map(([name, { drawings, attribution, others }]) => [
        name,
        { drawings, attribution, others },
      ]),
    );
    return session.set({ [CATEGORIES_KEY]: items }).catch(() => {});
  }

  function savePicks({ categories, words }: Cache): Promise<void> {
    const picks = Object.fromEntries(
      [...categories].map(([name, { used, last }]) => [name, { used, last }]),
    );
    return session
      .set({ [PICKS_KEY]: { words: Object.fromEntries(words), picks } })
      .catch(() => {});
  }

  return {
    async known(word) {
      const entry = (await currentCache()).words.get(normalizeWord(word));
      if (entry === undefined) return null;
      if ("reason" in entry) return { drawable: false, source: null };
      return { drawable: true, source: sourceOf(entry.category) };
    },
    async get(word, { another = false, scene: request } = {}) {
      // "Draw another" goes on with the pictures that the turn began with.
      const known = await (another ? (cache ??= readMirror(session)) : currentCache());
      const key = normalizeWord(word);
      let entry = known.words.get(key);
      if (entry === undefined) {
        const reply = await fetchAll(word);
        if ("error" in reply) return reply; // not cached: the next turn asks again
        const scenes = reply.matched ? readScenes(reply.scenes) : null;
        entry = reply.matched
          ? { category: reply.category, via: reply.via, ...(scenes === null ? {} : { rich: true }) }
          : { reason: reply.reason };
        // Another word may have brought this category already: keep its round going.
        if (reply.matched && !known.categories.has(reply.category)) {
          addCategory(known, reply);
          await saveCategories(known);
        }
        known.words.set(key, entry);
        if (scenes !== null) {
          known.scenes.set(key, scenes);
          while (known.scenes.size > SCENE_CACHE_LIMIT) forgetWord(known, first(known.scenes));
          await saveScenes(known);
        }
        while (known.words.size > WORD_CACHE_LIMIT) forgetWord(known, first(known.words));
      }
      if ("reason" in entry) {
        await savePicks(known);
        return entry.reason === "no-category"
          ? { matched: false, word, reason: "no-category" }
          : { matched: false, reason: entry.reason };
      }
      // Dropping a category drops its words too, so a known word always has its category.
      const category = known.categories.get(entry.category);
      if (category === undefined) throw new Error(`drawing cache: no ${entry.category}`);
      const source = sourceOf(entry.category);
      const scenes = request === undefined ? undefined : known.scenes.get(key);
      const pictures = picturesOf(category, scenes, request?.alone === true);
      const picture = pick(category, pictures, source === "icons", another);
      await savePicks(known);
      const { drawing, attribution, recipe, isSubject } = picture;
      const scene =
        recipe === null || scenes === undefined || request === undefined
          ? null
          : composeTurnScene(recipe, isSubject ? drawing : null, scenes.parts, request);
      return {
        matched: true,
        word,
        category: entry.category,
        via: entry.via,
        source,
        drawing,
        attribution,
        choices: pictures.length,
        ...(scene === null ? {} : { scene }),
      };
    },
  };
}

/**
 * A word's pictures, for icons in the order in which they are drawn. With `scenes`, those with a recipe
 * come first, and a recipe by hand whose subject isn't one of the word's own drawings is a picture too:
 * "beach" is a scene of several things. Not in Combination mode (`alone`), if it has no subject at all.
 */
function picturesOf(
  { drawings, attribution, others }: Category,
  scenes: WordScenes | undefined,
  alone: boolean,
): Picture[] {
  const own = [...drawings.map((drawing) => ({ drawing, attribution })), ...others];
  if (scenes === undefined) {
    return own.map((credited) => ({ ...credited, ...OUTLINE, id: credited.drawing.id }));
  }
  const { byHand, byRule } = scenes;
  const pictures = own.map((credited): Picture => {
    const { id } = credited.drawing;
    const hand = recipeFor(id, byHand);
    if (hand !== null) return { ...credited, id, recipe: hand, isSubject: true, tier: 0 };
    const rule = recipeFor(id, byRule);
    if (rule !== null) return { ...credited, id, recipe: rule, isSubject: true, tier: 1 };
    return { ...credited, ...OUTLINE, id };
  });
  const ids = new Set(own.map(({ drawing }) => drawing.id));
  const [fallback] = own;
  const more = byHand.flatMap((recipe, i): Picture[] => {
    if (fallback === undefined || recipe.drawings?.some((id) => ids.has(id)) === true) return [];
    if (alone && recipe.subject === undefined) return [];
    const id = `scene:${recipe.word}:${i}`;
    return [{ ...fallback, id, recipe, isSubject: false, tier: 0 }];
  });
  return [...more, ...pictures].sort((a, b) => a.tier - b.tier);
}

const OUTLINE = { recipe: null, isSubject: true, tier: 2 } as const;

/** Those of the lowest tier that there is. */
function firstTier(pictures: readonly Picture[]): Picture[] {
  const lowest = Math.min(...pictures.map(({ tier }) => tier));
  return pictures.filter(({ tier }) => tier === lowest);
}

/** Icon words' categories are "icons:<key>" (spec 08 §5); every other one is Quick, Draw!'s. */
function sourceOf(category: string): SourceKind {
  return category.startsWith(ICON_CATEGORY_PREFIX) ? "icons" : "quickdraw";
}

function first<K>(map: Map<K, unknown>): K {
  return map.keys().next().value as K;
}

/** The mirror, checked entry by entry: anything invalid is left out, or its picks start over. */
async function readMirror(session: SessionArea): Promise<Cache> {
  const items: Record<string, unknown> = await session
    .get([VERSION_KEY, CATEGORIES_KEY, SCENES_KEY, PICKS_KEY])
    .catch(() => ({}));
  const { words: storedWords, picks: storedPicks } = record(items[PICKS_KEY]);
  const categories = new Map<string, Category>();
  for (const [name, value] of Object.entries(record(items[CATEGORIES_KEY]))) {
    const { drawings, attribution, others = [] } = record(value);
    if (!Array.isArray(drawings) || drawings.length === 0 || !drawings.every(isDrawing)) continue;
    if (typeof attribution !== "string" || !isOthers(others)) continue;
    const { used, last } = record(record(storedPicks)[name]);
    categories.set(name, {
      drawings,
      attribution,
      others,
      used: Array.isArray(used) && used.every((id) => typeof id === "string") ? used : [],
      last: typeof last === "string" ? last : null,
    });
  }
  const words = new Map<string, WordEntry>();
  const scenes = new Map<string, WordScenes>();
  const storedScenes = record(items[SCENES_KEY]);
  for (const [word, value] of Object.entries(record(storedWords))) {
    const { category, via, rich, reason } = record(value);
    if (typeof category === "string" && categories.has(category) && typeof via === "string") {
      if (rich === true) {
        // Without its recipes the word is asked for again.
        const own = readScenes(storedScenes[word]);
        if (own === null) continue;
        scenes.set(word, own);
      }
      words.set(word, { category, via: via as MatchVia, ...(rich === true ? { rich } : {}) });
    } else if (reason === "no-category" || reason === "unsupported-language") {
      words.set(word, { reason });
    }
  }
  const version = items[VERSION_KEY];
  return { version: typeof version === "string" ? version : null, categories, words, scenes };
}

/** Enough of spec 04 §4's shape that the content script can't crash on it. */
function isAllDrawingsResponse(value: unknown): value is AllDrawingsResponse {
  const body = record(value);
  if (body.matched === false) {
    return body.reason === "no-category" || body.reason === "unsupported-language";
  }
  return (
    body.matched === true &&
    typeof body.word === "string" &&
    typeof body.category === "string" &&
    typeof body.via === "string" &&
    typeof body.attribution === "string" &&
    Array.isArray(body.drawings) &&
    body.drawings.length > 0 &&
    body.drawings.every(isDrawing) &&
    (body.others === undefined || isOthers(body.others))
  );
}

function isOthers(value: unknown): value is Credited[] {
  return (
    Array.isArray(value) &&
    value.every((other: unknown) => {
      const { drawing, attribution } = record(other);
      return isDrawing(drawing) && typeof attribution === "string";
    })
  );
}
