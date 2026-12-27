// RESOLVE_WORDS (docs/specs/07-word-choice.md §5): which of the words offered during the choose
// phase AutoSketch can draw. Answered from what the drawing cache already knows, then from this
// session's earlier answers, then with one GET /api/v1/resolve for the rest. Answers are kept for
// the browser session, or until the API has other data, and mirrored to chrome.storage.session, since
// MV3 workers stop when idle.
import { normalizeWord, type ResolveReply, type WordResolution } from "@autosketch/shared";
import type { DataVersion } from "./data-version";
import { API_ERRORS, FETCH_TIMEOUT_MS, type Drawability, type SessionArea } from "./drawings";

/** The session mirror: `[normalized word, answer][]`, oldest first. */
export const RESOLVE_KEY = "resolve-words";
/** The version of the API's data that they are from (`DataVersion`). */
export const RESOLVE_VERSION_KEY = "resolve-version";
/** Words kept; the oldest goes first. */
export const RESOLVE_CACHE_LIMIT = 500;
/** Most words the API takes in one request (spec 04 §4). The game offers at most 5. */
export const RESOLVE_BATCH_LIMIT = 10;
/** The API's word limit, in Unicode characters: a longer word can't match, so it isn't sent. */
const MAX_WORD_LENGTH = 64;

const NOT_DRAWABLE: Drawability = { drawable: false, source: null };

export type WordResolverOptions = {
  /** API base URL without a trailing slash (`resolveApiBase`). */
  base: string;
  session: SessionArea;
  /** The drawing cache's answer for a word it already knows (`DrawingSource.known`). */
  known(word: string): Promise<Drawability | null>;
  /** The API's data now: another one than the answers are from empties the cache. */
  version: DataVersion;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

export type WordResolver = {
  /** One result per word, in order. Never rejects for an API failure: that is an error reply. */
  resolve(words: readonly string[]): Promise<ResolveReply>;
};

export function createWordResolver({
  base,
  session,
  known,
  version,
  fetch: fetchImpl = (input, init) => fetch(input, init),
  timeoutMs = FETCH_TIMEOUT_MS,
}: WordResolverOptions): WordResolver {
  /** Read from the mirror once, on first use; requests made meanwhile share the read. */
  let cache: Promise<Answers> | null = null;

  /** The answers so far, without those from before the API's data changed. */
  async function currentAnswers(): Promise<Map<string, Drawability>> {
    const [stored, current] = await Promise.all([
      (cache ??= readMirror(session)),
      version.current(),
    ]);
    if (current !== null && current !== stored.version) {
      stored.version = current;
      stored.answers.clear();
      await session.set({ [RESOLVE_VERSION_KEY]: current, [RESOLVE_KEY]: [] }).catch(() => {});
    }
    return stored.answers;
  }

  async function ask(words: string[]): Promise<WordResolution[] | { error: string }> {
    let response: Response;
    try {
      const url = `${base}/api/v1/resolve?words=${words.map(encodeURIComponent).join(",")}`;
      const signal = AbortSignal.timeout(timeoutMs);
      response = await fetchImpl(url, { signal, cache: "no-cache" }); // as in drawings.ts
    } catch {
      return { error: API_ERRORS.unreachable };
    }
    if (response.status === 429) return { error: API_ERRORS.busy };
    if (!response.ok) return { error: API_ERRORS.http(response.status) };
    const body: unknown = await response.json().catch(() => null);
    return readResults(body, words) ?? { error: API_ERRORS.unexpected };
  }

  return {
    async resolve(words) {
      const answers = await currentAnswers();
      /** This request's answers, by normalized word. */
      const found = new Map<string, Drawability>();
      /** Words to ask the API about: one per normalized word, trimmed. */
      const asking = new Map<string, string>();
      for (const word of words) {
        const key = normalizeWord(word);
        if (found.has(key) || asking.has(key)) continue;
        const trimmed = word.trim();
        // Nothing the API could match: no letters or digits, or over its length limit.
        if (key === "" || [...trimmed].length > MAX_WORD_LENGTH) {
          found.set(key, NOT_DRAWABLE);
          continue;
        }
        const local = (await known(word)) ?? answers.get(key);
        if (local !== undefined) found.set(key, local);
        else asking.set(key, trimmed);
      }

      if (asking.size > 0) {
        const batches = chunk([...asking.values()], RESOLVE_BATCH_LIMIT);
        const replies = await Promise.all(batches.map(ask));
        for (const reply of replies) if ("error" in reply) return reply; // not cached
        for (const { word, drawable, source } of replies.flat() as WordResolution[]) {
          const key = normalizeWord(word);
          found.set(key, { drawable, source });
          answers.delete(key); // re-added as the newest
          answers.set(key, { drawable, source });
        }
        while (answers.size > RESOLVE_CACHE_LIMIT) answers.delete(first(answers));
        await session.set({ [RESOLVE_KEY]: [...answers] }).catch(() => {});
      }

      return {
        results: words.map((word) => ({
          word,
          ...(found.get(normalizeWord(word)) ?? NOT_DRAWABLE),
        })),
      };
    },
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function first<K>(map: Map<K, unknown>): K {
  return map.keys().next().value as K;
}

type Answers = { version: string | null; answers: Map<string, Drawability> };

/** The mirror, checked entry by entry: anything invalid is left out. */
async function readMirror(session: SessionArea): Promise<Answers> {
  const items: Record<string, unknown> = await session
    .get([RESOLVE_KEY, RESOLVE_VERSION_KEY])
    .catch(() => ({}));
  const stored = items[RESOLVE_KEY];
  const from = items[RESOLVE_VERSION_KEY];
  const version = typeof from === "string" ? from : null;
  const answers = new Map<string, Drawability>();
  if (!Array.isArray(stored)) return { version, answers };
  for (const entry of stored.slice(-RESOLVE_CACHE_LIMIT)) {
    if (!Array.isArray(entry) || typeof entry[0] !== "string") continue;
    const answer = readDrawability(entry[1]);
    if (answer !== null) answers.set(entry[0], answer);
  }
  return { version, answers };
}

/** `{ drawable, source }` as the API gives it: a source exactly when drawable. */
function readDrawability(value: unknown): Drawability | null {
  if (typeof value !== "object" || value === null) return null;
  const { drawable, source } = value as Record<string, unknown>;
  if (drawable === false && source === null) return NOT_DRAWABLE;
  if (drawable === true && (source === "quickdraw" || source === "icons")) {
    return { drawable, source };
  }
  return null;
}

/** The API's results for exactly `words`, in order (spec 07 §5); null for anything else. */
function readResults(body: unknown, words: string[]): WordResolution[] | null {
  if (typeof body !== "object" || body === null) return null;
  const { results } = body as Record<string, unknown>;
  if (!Array.isArray(results) || results.length !== words.length) return null;
  const read: WordResolution[] = [];
  for (const [i, result] of results.entries()) {
    const answer = readDrawability(result);
    if (answer === null || (result as Record<string, unknown>).word !== words[i]) return null;
    read.push({ word: words[i] as string, ...answer });
  }
  return read;
}
