// Getting drawings from the API for the content script (docs/specs/01-architecture.md "Background
// worker", spec 04 §4), with the session cache: a Map by normalized word, mirrored to
// chrome.storage.session because MV3 workers are stopped when idle.
import { normalizeWord, type DrawingResponse, type GetDrawingReply } from "@autosketch/shared";

/** The part of `chrome.storage.session` used here (and by the status store). */
export type SessionArea = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};

export const DRAWING_CACHE_KEY = "drawings";
/** Words kept; the oldest goes first. */
export const DRAWING_CACHE_LIMIT = 100;
export const FETCH_TIMEOUT_MS = 10_000;

export type DrawingSourceOptions = {
  /** API base URL without a trailing slash (`resolveApiBase`). */
  base: string;
  session: SessionArea;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

export type DrawingSource = { get(word: string): Promise<GetDrawingReply> };

export function createDrawingSource({
  base,
  session,
  fetch: fetchImpl = (input, init) => fetch(input, init),
  timeoutMs = FETCH_TIMEOUT_MS,
}: DrawingSourceOptions): DrawingSource {
  /** Read from the mirror once, on first use; requests made meanwhile share the read. */
  let cache: Promise<Map<string, DrawingResponse>> | null = null;

  async function readMirror(): Promise<Map<string, DrawingResponse>> {
    // The mirror only saves fetches: if it can't be read, start empty.
    const stored = await session.get(DRAWING_CACHE_KEY).then(
      (items) => items[DRAWING_CACHE_KEY],
      () => undefined,
    );
    const entries =
      typeof stored === "object" && stored !== null
        ? Object.entries(stored).filter((entry): entry is [string, DrawingResponse] =>
            isDrawingResponse(entry[1]),
          )
        : [];
    return new Map(entries);
  }

  async function fetchDrawing(word: string): Promise<GetDrawingReply> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}/api/v1/drawing?word=${encodeURIComponent(word)}`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { error: "Couldn't reach the AutoSketch server" };
    }
    // 400 means the word is empty or over 64 characters: no category can match it.
    if (response.status === 400) return { matched: false, word, reason: "no-category" };
    if (response.status === 429) {
      return { error: "The AutoSketch server is busy; try again in a minute" };
    }
    if (!response.ok) return { error: `The AutoSketch server answered HTTP ${response.status}` };
    const body: unknown = await response.json().catch(() => null);
    return isDrawingResponse(body)
      ? body
      : { error: "The AutoSketch server sent an unexpected answer" };
  }

  return {
    async get(word) {
      const key = normalizeWord(word);
      const known = await (cache ??= readMirror());
      const cached = known.get(key);
      if (cached !== undefined) return cached;
      const reply = await fetchDrawing(word);
      if ("error" in reply) return reply;
      known.set(key, reply);
      while (known.size > DRAWING_CACHE_LIMIT) known.delete(known.keys().next().value as string);
      await session.set({ [DRAWING_CACHE_KEY]: Object.fromEntries(known) }).catch(() => {});
      return reply;
    },
  };
}

/** Enough of spec 04 §4's shape that the content script can't crash on it. */
function isDrawingResponse(value: unknown): value is DrawingResponse {
  if (typeof value !== "object" || value === null || !("matched" in value)) return false;
  if (value.matched === false) return "reason" in value && typeof value.reason === "string";
  if (value.matched !== true || !("drawing" in value) || !("word" in value)) return false;
  const { drawing } = value;
  if (typeof drawing !== "object" || drawing === null || !("strokes" in drawing)) return false;
  return (
    Array.isArray(drawing.strokes) &&
    drawing.strokes.every(
      (stroke: unknown) =>
        Array.isArray(stroke) &&
        stroke.length === 2 &&
        stroke.every(
          (axis: unknown) => Array.isArray(axis) && axis.every((n) => typeof n === "number"),
        ),
    )
  );
}
