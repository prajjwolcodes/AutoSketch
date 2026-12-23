// Getting drawings from the API for the content script (docs/specs/01-architecture.md "Background
// worker", spec 03 §6, spec 04 §4). The first time a word comes up, the background fetches every
// drawing of its category (`all=1`) and keeps them for the session. Each turn then gets one picked
// at random from those not used yet, so a category's 30 drawings all come up before any repeats. An
// icon word's few drawings have an order instead: a turn starts with the first, and "Draw another"
// goes through the rest (T9.2). The cache is mirrored to chrome.storage.session because MV3 workers
// are stopped when idle.
import {
  ICON_CATEGORY_PREFIX,
  normalizeWord,
  type AllDrawingsResponse,
  type DrawingResponse,
  type GetDrawingReply,
  type MatchVia,
  type QDDrawing,
  type SourceKind,
} from "@autosketch/shared";

/** The part of `chrome.storage.session` used here (and by the status store). */
export type SessionArea = {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};

/** Each cached category's drawings and credits, oldest first. Written when that list changes. */
export const CATEGORIES_KEY = "drawing-categories";
/** Which category each word resolved to, and which drawings are still unused. Written every pick. */
export const PICKS_KEY = "drawing-picks";
/** Categories kept (about 10 KB each); the oldest goes first, with its words. */
export const CATEGORY_CACHE_LIMIT = 100;
/** Words kept, matched or not; the oldest goes first. */
export const WORD_CACHE_LIMIT = 500;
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
type WordEntry = { category: string; via: MatchVia } | { reason: NoMatch["reason"] };
/** A drawing with its own credit: an icon word's can come from different sets (spec 04 §4). */
type Credited = { drawing: QDDrawing; attribution: string };
type Category = {
  drawings: QDDrawing[];
  attribution: string;
  /** An icon word's further drawings, in the order "Draw another" goes through them. */
  others: Credited[];
  /** Indexes into `drawings` not picked in the current round. Quick, Draw! only. */
  unused: number[];
  /** The last index picked: from `drawings`, then `others`. */
  last: number | null;
};
type Cache = { categories: Map<string, Category>; words: Map<string, WordEntry> };

export type DrawingSourceOptions = {
  /** API base URL without a trailing slash (`resolveApiBase`). */
  base: string;
  session: SessionArea;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Uniform source in [0, 1) for the pick. Default `Math.random`. */
  random?: () => number;
};

export type DrawingSource = {
  /** `another`: a different drawing than the word got last, if it has one ("Draw another"). */
  get(word: string, options?: { another?: boolean }): Promise<GetDrawingReply>;
  /** What the cache already knows about the word (by `normalizeWord`), without fetching; else null. */
  known(word: string): Promise<Drawability | null>;
};

export function createDrawingSource({
  base,
  session,
  fetch: fetchImpl = (input, init) => fetch(input, init),
  timeoutMs = FETCH_TIMEOUT_MS,
  random = Math.random,
}: DrawingSourceOptions): DrawingSource {
  /** Read from the mirror once, on first use; requests made meanwhile share the read. */
  let cache: Promise<Cache> | null = null;

  async function fetchAll(word: string): Promise<AllDrawingsResponse | { error: string }> {
    let response: Response;
    try {
      const url = `${base}/api/v1/drawing?word=${encodeURIComponent(word)}&all=1`;
      response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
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
  function pick(category: Category, ordered: boolean, another: boolean): Credited {
    const { drawings, attribution, others, unused } = category;
    const all = [...drawings.map((drawing) => ({ drawing, attribution })), ...others];
    let index: number;
    if (ordered) {
      index = another && category.last !== null ? (category.last + 1) % all.length : 0;
    } else {
      if (unused.length === 0) unused.push(...drawings.keys()); // a new round
      let i = Math.floor(random() * unused.length);
      // Only at a round's start can this be the drawing just drawn: take the next one instead.
      if (unused[i] === category.last) i = (i + 1) % unused.length;
      index = unused.splice(i, 1)[0] ?? 0;
    }
    category.last = index;
    return all[index] as Credited;
  }

  /** Adds a fetched category; drops the oldest beyond the limit, and the words that led to it. */
  function addCategory(known: Cache, reply: Extract<AllDrawingsResponse, { matched: true }>): void {
    known.categories.set(reply.category, {
      drawings: reply.drawings,
      attribution: reply.attribution,
      others: (reply.others ?? []).map(({ drawing, attribution }) => ({ drawing, attribution })),
      unused: reply.drawings.map((_, i) => i),
      last: null,
    });
    while (known.categories.size > CATEGORY_CACHE_LIMIT) {
      const oldest = first(known.categories);
      known.categories.delete(oldest);
      for (const [word, entry] of known.words) {
        if ("category" in entry && entry.category === oldest) known.words.delete(word);
      }
    }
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
      [...categories].map(([name, { unused, last }]) => [name, { unused, last }]),
    );
    return session
      .set({ [PICKS_KEY]: { words: Object.fromEntries(words), picks } })
      .catch(() => {});
  }

  return {
    async known(word) {
      const entry = (await (cache ??= readMirror(session))).words.get(normalizeWord(word));
      if (entry === undefined) return null;
      if ("reason" in entry) return { drawable: false, source: null };
      return { drawable: true, source: sourceOf(entry.category) };
    },
    async get(word, { another = false } = {}) {
      const known = await (cache ??= readMirror(session));
      const key = normalizeWord(word);
      let entry = known.words.get(key);
      if (entry === undefined) {
        const reply = await fetchAll(word);
        if ("error" in reply) return reply; // not cached: the next turn asks again
        entry = reply.matched
          ? { category: reply.category, via: reply.via }
          : { reason: reply.reason };
        // Another word may have brought this category already: keep its round going.
        if (reply.matched && !known.categories.has(reply.category)) {
          addCategory(known, reply);
          await saveCategories(known);
        }
        known.words.set(key, entry);
        while (known.words.size > WORD_CACHE_LIMIT) known.words.delete(first(known.words));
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
      const { drawing, attribution } = pick(category, source === "icons", another);
      await savePicks(known);
      return {
        matched: true,
        word,
        category: entry.category,
        via: entry.via,
        source,
        drawing,
        attribution,
        choices: category.drawings.length + category.others.length,
      };
    },
  };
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
    .get([CATEGORIES_KEY, PICKS_KEY])
    .catch(() => ({}));
  const { words: storedWords, picks: storedPicks } = record(items[PICKS_KEY]);
  const categories = new Map<string, Category>();
  for (const [name, value] of Object.entries(record(items[CATEGORIES_KEY]))) {
    const { drawings, attribution, others = [] } = record(value);
    if (!Array.isArray(drawings) || drawings.length === 0 || !drawings.every(isDrawing)) continue;
    if (typeof attribution !== "string" || !isOthers(others)) continue;
    const isIndex =
      (count: number) =>
      (i: unknown): i is number =>
        typeof i === "number" && Number.isInteger(i) && i >= 0 && i < count;
    const { unused, last } = record(record(storedPicks)[name]);
    categories.set(name, {
      drawings,
      attribution,
      others,
      unused:
        Array.isArray(unused) && unused.every(isIndex(drawings.length))
          ? unused
          : drawings.map((_, i) => i),
      last: isIndex(drawings.length + others.length)(last) ? last : null,
    });
  }
  const words = new Map<string, WordEntry>();
  for (const [word, value] of Object.entries(record(storedWords))) {
    const { category, via, reason } = record(value);
    if (typeof category === "string" && categories.has(category) && typeof via === "string") {
      words.set(word, { category, via: via as MatchVia });
    } else if (reason === "no-category" || reason === "unsupported-language") {
      words.set(word, { reason });
    }
  }
  return { categories, words };
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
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

function isDrawing(value: unknown): value is QDDrawing {
  const { strokes } = record(value);
  return (
    Array.isArray(strokes) &&
    strokes.every(
      (stroke: unknown) =>
        Array.isArray(stroke) &&
        stroke.length === 2 &&
        stroke.every(
          (axis: unknown) => Array.isArray(axis) && axis.every((n) => typeof n === "number"),
        ),
    )
  );
}
