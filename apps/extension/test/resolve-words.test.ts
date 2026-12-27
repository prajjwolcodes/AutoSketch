// T8.5: the background's RESOLVE_WORDS (docs/specs/07-word-choice.md §5) with a fake fetch: local
// answers from the drawing cache, one request for the rest, the session cache and its mirror, errors.
import type { AllDrawingsResponse, QDDrawing } from "@autosketch/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  API_ERRORS,
  createDrawingSource,
  FETCH_TIMEOUT_MS,
  type Drawability,
  type SessionArea,
} from "../src/background/drawings";
import {
  createWordResolver,
  RESOLVE_BATCH_LIMIT,
  RESOLVE_CACHE_LIMIT,
  RESOLVE_KEY,
  RESOLVE_VERSION_KEY,
} from "../src/background/resolve";

const BASE = "https://api.test";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The fake API's rule: words starting with "c" are Quick, Draw!'s, with "l" icons, others nothing. */
function answer(word: string) {
  const first = word.trim().toLowerCase()[0];
  if (first === "c")
    return { word, drawable: true, source: "quickdraw", category: word, via: "exact" };
  if (first === "l")
    return { word, drawable: true, source: "icons", category: `icons:${word}`, via: "icon" };
  return { word, drawable: false, source: null };
}

/** The `words` the fake API got, decoded, per request. */
const askedFor = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("words")?.split(","));

function memorySession(initial: Record<string, unknown> = {}) {
  const items: Record<string, unknown> = structuredClone(initial);
  const area = {
    items,
    failing: false,
    reads: 0,
    async get(keys: string | string[]) {
      area.reads += 1;
      if (area.failing) throw new Error("storage unavailable");
      const wanted = typeof keys === "string" ? [keys] : keys;
      return Object.fromEntries(
        wanted.filter((key) => key in items).map((key) => [key, structuredClone(items[key])]),
      );
    },
    async set(next: Record<string, unknown>) {
      if (area.failing) throw new Error("storage unavailable");
      Object.assign(items, structuredClone(next));
    },
  } satisfies SessionArea & Record<string, unknown>;
  return area;
}

let session: ReturnType<typeof memorySession>;
let fetch: ReturnType<typeof vi.fn<typeof globalThis.fetch>>;
let known: Map<string, Drawability>;
/** What the fake API's health check says its data is; null: no answer. */
let data: string | null;
const version = { current: async () => data };

beforeEach(() => {
  session = memorySession();
  known = new Map();
  data = null;
  fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const words = new URL(String(input)).searchParams.get("words")?.split(",") ?? [];
    return json({ results: words.map(answer) });
  });
});

const resolver = (options: { timeoutMs?: number } = {}) =>
  createWordResolver({
    base: BASE,
    session,
    fetch,
    version,
    known: async (word) => known.get(word.trim().toLowerCase()) ?? null,
    ...options,
  });

describe("createWordResolver", () => {
  it("asks again once the API's data has changed, and only then", async () => {
    data = "a,b,c";
    const words = resolver();
    await words.resolve(["cat"]);
    await words.resolve(["cat"]);
    expect(askedFor(fetch)).toEqual([["cat"]]);
    expect(fetch.mock.calls[0]![1]?.cache).toBe("no-cache"); // nor the browser's copy
    // The API can't be asked: that says nothing about its data.
    data = null;
    await words.resolve(["cat"]);
    expect(fetch).toHaveBeenCalledTimes(1);
    data = "a,b,d";
    await words.resolve(["cat"]);
    expect(askedFor(fetch)).toEqual([["cat"], ["cat"]]);
    expect(session.items[RESOLVE_VERSION_KEY]).toBe("a,b,d");
    // A restarted worker finds the answers of that data, and drops them for other data.
    await resolver().resolve(["cat"]);
    expect(fetch).toHaveBeenCalledTimes(2);
    data = "a,b,e";
    await resolver().resolve(["cat"]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("asks the API once for all the words, each encoded and joined with literal commas", async () => {
    const reply = await resolver().resolve(["cat", "London Eye", "puppet", "a&b"]);
    expect(reply).toEqual({
      results: [
        { word: "cat", drawable: true, source: "quickdraw" },
        { word: "London Eye", drawable: true, source: "icons" },
        { word: "puppet", drawable: false, source: null },
        { word: "a&b", drawable: false, source: null },
      ],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE}/api/v1/resolve?words=cat,London%20Eye,puppet,a%26b`);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("answers from the drawing cache first, and asks only about the rest", async () => {
    known.set("cat", { drawable: true, source: "quickdraw" });
    known.set("puppet", { drawable: false, source: null });
    const reply = await resolver().resolve(["cat", "lock", "puppet"]);
    expect(reply).toEqual({
      results: [
        { word: "cat", drawable: true, source: "quickdraw" },
        { word: "lock", drawable: true, source: "icons" },
        { word: "puppet", drawable: false, source: null },
      ],
    });
    expect(askedFor(fetch)).toEqual([["lock"]]);
    known.set("lock", { drawable: true, source: "icons" });
    await resolver().resolve(["cat", "puppet"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("caches answers by normalized word, echoing each word as asked", async () => {
    const words = resolver();
    await words.resolve(["Cat", "puppet"]);
    expect(await words.resolve([" CAT ", "Puppet!"])).toEqual({
      results: [
        { word: " CAT ", drawable: true, source: "quickdraw" },
        { word: "Puppet!", drawable: false, source: null },
      ],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("asks once per normalized word and answers every copy", async () => {
    const reply = await resolver().resolve(["cat", "Cat", "cat"]);
    expect(askedFor(fetch)).toEqual([["cat"]]);
    expect(reply).toEqual({
      results: ["cat", "Cat", "cat"].map((word) => ({ word, drawable: true, source: "quickdraw" })),
    });
  });

  it("never sends a word the API can't match: no letters or digits, or over 64 characters", async () => {
    const long = "c".repeat(65);
    const reply = await resolver().resolve(["?!", long, "c".repeat(64)]);
    expect(reply).toEqual({
      results: [
        { word: "?!", drawable: false, source: null },
        { word: long, drawable: false, source: null },
        { word: "c".repeat(64), drawable: true, source: "quickdraw" },
      ],
    });
    expect(askedFor(fetch)).toEqual([["c".repeat(64)]]);
  });

  it(`sends more than ${RESOLVE_BATCH_LIMIT} words in requests of ${RESOLVE_BATCH_LIMIT}`, async () => {
    const words = Array.from({ length: 12 }, (_, i) => `cat${i}`);
    const reply = await resolver().resolve(words);
    expect(askedFor(fetch)).toEqual([words.slice(0, 10), words.slice(10)]);
    expect("results" in reply && reply.results).toHaveLength(12);
  });

  it("mirrors the answers to session storage; a restarted worker reads them once, without fetching", async () => {
    await resolver().resolve(["cat", "puppet"]);
    expect(session.items[RESOLVE_KEY]).toEqual([
      ["cat", { drawable: true, source: "quickdraw" }],
      ["puppet", { drawable: false, source: null }],
    ]);
    session.reads = 0;
    const restarted = resolver();
    const [a, b] = await Promise.all([restarted.resolve(["cat"]), restarted.resolve(["puppet"])]);
    expect(a).toEqual({ results: [{ word: "cat", drawable: true, source: "quickdraw" }] });
    expect(b).toEqual({ results: [{ word: "puppet", drawable: false, source: null }] });
    expect(session.reads).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("leaves out what isn't valid in the mirror", async () => {
    session = memorySession({
      [RESOLVE_KEY]: [
        ["cat", { drawable: true, source: "quickdraw" }],
        ["lock", { drawable: true, source: null }],
        ["dog", { drawable: false, source: "quickdraw" }],
        ["cup", { drawable: "yes", source: "icons" }],
        [1, { drawable: false, source: null }],
        "puppet",
      ],
    });
    await resolver().resolve(["cat", "lock", "dog", "cup"]);
    expect(askedFor(fetch)).toEqual([["lock", "dog", "cup"]]);
    session = memorySession({ [RESOLVE_KEY]: { cat: { drawable: true, source: "quickdraw" } } });
    await resolver().resolve(["cat"]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it(`keeps the newest ${RESOLVE_CACHE_LIMIT} words`, async () => {
    const words = resolver();
    const all = Array.from({ length: RESOLVE_CACHE_LIMIT + 1 }, (_, i) => `w${i}`);
    for (let i = 0; i < all.length; i += 10) await words.resolve(all.slice(i, i + 10));
    const mirror = session.items[RESOLVE_KEY] as [string, Drawability][];
    expect(mirror).toHaveLength(RESOLVE_CACHE_LIMIT);
    expect(mirror[0]?.[0]).toBe("w1");
    fetch.mockClear();
    await words.resolve(["w1", "w500"]);
    expect(fetch).not.toHaveBeenCalled();
    await words.resolve(["w0"]);
    expect(askedFor(fetch)).toEqual([["w0"]]);
  });

  it("still answers when session storage fails", async () => {
    session.failing = true;
    const words = resolver();
    expect(await words.resolve(["cat"])).toEqual({
      results: [{ word: "cat", drawable: true, source: "quickdraw" }],
    });
    await words.resolve(["cat"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  describe("errors, with GET_DRAWING's texts, not cached", () => {
    it.each([
      [
        "no connection",
        () => Promise.reject(new TypeError("Failed to fetch")),
        API_ERRORS.unreachable,
      ],
      ["HTTP 429", async () => json({ error: "rate-limited" }, 429), API_ERRORS.busy],
      ["HTTP 500", async () => new Response("oops", { status: 500 }), API_ERRORS.http(500)],
      ["HTTP 400", async () => json({ error: "too-many-words" }, 400), API_ERRORS.http(400)],
      ["not JSON", async () => new Response("<html>"), API_ERRORS.unexpected],
      ["no results", async () => json({ matched: true }), API_ERRORS.unexpected],
      ["too few results", async () => json({ results: [answer("cat")] }), API_ERRORS.unexpected],
      [
        "another word",
        async () => json({ results: [answer("cat"), answer("cow")] }),
        API_ERRORS.unexpected,
      ],
      [
        "a bad source",
        async () =>
          json({ results: [answer("cat"), { word: "lock", drawable: true, source: "x" }] }),
        API_ERRORS.unexpected,
      ],
    ])("%s", async (_case, respond, error) => {
      fetch.mockImplementationOnce(respond as typeof globalThis.fetch);
      const words = resolver();
      expect(await words.resolve(["cat", "lock"])).toEqual({ error });
      expect(session.items[RESOLVE_KEY]).toBeUndefined();
      expect(await words.resolve(["cat", "lock"])).toMatchObject({ results: [{}, {}] });
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("gives up after timeoutMs (default FETCH_TIMEOUT_MS, 10 s)", async () => {
      expect(FETCH_TIMEOUT_MS).toBe(10_000);
      fetch.mockImplementationOnce(
        (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          }),
      );
      expect(await resolver({ timeoutMs: 20 }).resolve(["cat"])).toEqual({
        error: API_ERRORS.unreachable,
      });
    });
  });
});

describe("DrawingSource.known (the drawing cache's word map)", () => {
  const drawings: QDDrawing[] = [{ id: "1", strokes: [[[0], [0]]], width: 256, height: 256 }];
  const allReply = (word: string, category: string): AllDrawingsResponse =>
    category.startsWith("icons:")
      ? {
          matched: true,
          word,
          category: category as `icons:${string}`,
          via: "icon",
          source: "icons",
          drawings,
          attribution: "Lucide by Lucide Contributors, ISC",
          set: {
            prefix: "lucide",
            name: "Lucide",
            author: "Lucide Contributors",
            licence: "ISC",
            licenceUrl: "https://github.com/lucide-icons/lucide/blob/main/LICENSE",
          },
        }
      : {
          matched: true,
          word,
          category,
          via: "exact",
          source: "quickdraw",
          drawings,
          attribution: "a",
        };

  it("answers for words it has fetched, by normalized form, and null for others", async () => {
    const drawingFetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const word = new URL(String(input)).searchParams.get("word") ?? "";
      if (word === "puppet") return json({ matched: false, word, reason: "no-category" });
      return json(allReply(word, word === "lock" ? "icons:lock" : "cat"));
    });
    const drawings = createDrawingSource({ base: BASE, session, version, fetch: drawingFetch });
    expect(await drawings.known("cat")).toBeNull();
    for (const word of ["cat", "lock", "puppet"]) await drawings.get(word);
    expect(await drawings.known(" CAT")).toEqual({ drawable: true, source: "quickdraw" });
    expect(await drawings.known("Lock")).toEqual({ drawable: true, source: "icons" });
    expect(await drawings.known("puppet")).toEqual({ drawable: false, source: null });
    expect(await drawings.known("dog")).toBeNull();
    expect(drawingFetch).toHaveBeenCalledTimes(3);
  });
});
