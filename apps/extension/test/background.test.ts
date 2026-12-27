// T4.6: the background worker's GET_DRAWING with its per-category cache (spec 03 §6), the status
// store and the message handler (docs/specs/01-architecture.md, spec 04 §4), with a fake fetch.
import type {
  AllDrawingsResponse,
  QDDrawing,
  ResolveReply,
  Status,
  TurnDrawing,
} from "@autosketch/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { DEFAULT_API_BASE, resolveApiBase } from "../src/api-base";
import { ANOTHER_COMMAND } from "../src/background/another";
import {
  CATEGORIES_KEY,
  CATEGORY_CACHE_LIMIT,
  createDrawingSource,
  FETCH_TIMEOUT_MS,
  PICKS_KEY,
  VERSION_KEY,
  WORD_CACHE_LIMIT,
  type DrawingSource,
  type SessionArea,
} from "../src/background/drawings";
import { createMessageHandler } from "../src/background/handler";
import { createStatusStore, STATUS_KEY } from "../src/background/status";
import { iconPaths, TOGGLE_COMMAND } from "../src/background/switch";
import background, { toggleFailed, WELCOME_PATH } from "../src/entrypoints/background";
import { sendMessage } from "../src/messaging";
import { readSettings, SETTINGS_KEY, writeSettings } from "../src/settings";
import { replace, stubSetIcon } from "./fixtures/browser-stubs";

const BASE = "https://api.test";
const ATTRIBUTION = "Quick, Draw! by Google Creative Lab, CC BY 4.0";

/** `count` drawings with ids "<category>-0", "<category>-1", … */
function drawingsOf(category: string, count = 30): QDDrawing[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${category}-${i}`,
    strokes: [
      [
        [0, i],
        [0, i],
      ],
    ],
    width: 256,
    height: 256,
  }));
}

/** The fake API's word → category rule: "cats" and "kitten" are cats, anything else is itself. */
const categoryOf = (word: string) => {
  const normal = word.trim().toLowerCase();
  return normal === "cats" || normal === "kitten" ? "cat" : normal;
};

function allReply(word: string, count = 30): AllDrawingsResponse {
  const category = categoryOf(word);
  return {
    matched: true,
    word,
    category,
    via: category === word ? "exact" : "plural",
    source: "quickdraw",
    drawings: drawingsOf(category, count),
    attribution: ATTRIBUTION,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** An in-memory session area that can be made to fail; counts reads and writes per key. */
function memorySession(initial: Record<string, unknown> = {}) {
  const items: Record<string, unknown> = structuredClone(initial);
  const area = {
    items,
    failing: false,
    reads: 0,
    writes: {} as Record<string, number>,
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
      for (const key of Object.keys(next)) area.writes[key] = (area.writes[key] ?? 0) + 1;
      Object.assign(items, structuredClone(next));
    },
  } satisfies SessionArea & Record<string, unknown>;
  return area;
}

describe("resolveApiBase", () => {
  it("uses WXT_API_BASE without trailing slashes, else production", () => {
    expect(resolveApiBase("http://localhost:3000/")).toBe("http://localhost:3000");
    expect(resolveApiBase(" https://x.test// ")).toBe("https://x.test");
    expect(resolveApiBase(undefined)).toBe(DEFAULT_API_BASE);
    expect(resolveApiBase("  ")).toBe(DEFAULT_API_BASE);
    expect(DEFAULT_API_BASE).toBe("https://auto-sketch.vercel.app");
  });
});

describe("createDrawingSource", () => {
  let session: ReturnType<typeof memorySession>;
  let fetch: ReturnType<typeof vi.fn<typeof globalThis.fetch>>;
  /** The pick's random value; tests change it between picks. */
  let r: number;
  /** What the fake API's health check says its data is; null: no answer. */
  let data: string | null;
  const version = { current: vi.fn(async () => data) };

  beforeEach(() => {
    session = memorySession();
    r = 0.5;
    data = "data-1";
    version.current.mockClear();
    fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      return json(allReply(new URL(String(input)).searchParams.get("word") ?? ""));
    });
  });

  const source = () =>
    createDrawingSource({ base: BASE, session, version, fetch, random: () => r });
  const ids = async (drawings: ReturnType<typeof source>, word: string, picks: number) => {
    const result: string[] = [];
    for (let i = 0; i < picks; i++) {
      const reply = await drawings.get(word);
      if (!("matched" in reply) || !reply.matched)
        throw new Error(`no drawing: ${JSON.stringify(reply)}`);
      result.push(reply.drawing.id);
    }
    return result;
  };

  it("asks for every drawing of the category (all=1), the word URL-encoded, with a timeout", async () => {
    const reply = await source().get("ice cream & cone");
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${BASE}/api/v1/drawing?word=ice%20cream%20%26%20cone&all=1&scene=1`);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.cache).toBe("no-cache");
    // One of them, in spec 04's single-drawing shape, for the content script.
    expect(reply).toEqual({
      matched: true,
      word: "ice cream & cone",
      category: "ice cream & cone",
      via: "exact",
      source: "quickdraw",
      drawing: drawingsOf("ice cream & cone")[15]!, // r = 0.5 of 30
      attribution: ATTRIBUTION,
      choices: 30,
    } satisfies TurnDrawing);
  });

  it("draws an icon word (spec 08 §5): source icons, its one drawing every turn", async () => {
    const icon: QDDrawing = {
      id: "lucide:lock",
      strokes: [
        [
          [0, 255],
          [0, 255],
        ],
      ],
      width: 256,
      height: 256,
    };
    fetch.mockImplementation(async () =>
      json({
        matched: true,
        word: "locks",
        category: "icons:lock",
        via: "icon",
        source: "icons",
        drawings: [icon],
        attribution: "Lucide by Lucide Contributors, ISC",
        set: {
          prefix: "lucide",
          name: "Lucide",
          author: "Lucide Contributors",
          licence: "ISC",
          licenceUrl: "https://github.com/lucide-icons/lucide/blob/main/LICENSE",
        },
      } satisfies AllDrawingsResponse),
    );
    const drawings = source();
    const expected: TurnDrawing = {
      matched: true,
      word: "locks",
      category: "icons:lock",
      via: "icon",
      source: "icons",
      drawing: icon,
      attribution: "Lucide by Lucide Contributors, ISC",
      choices: 1,
    };
    expect(await drawings.get("locks")).toEqual(expected);
    expect(await drawings.get("locks")).toEqual(expected);
    expect(await drawings.known("Locks")).toEqual({ drawable: true, source: "icons" });
    expect(fetch).toHaveBeenCalledTimes(1);
    // "Draw another" has nothing else to give.
    expect(await drawings.get("locks", { another: true })).toEqual(expected);
  });

  describe("an icon word with others, for Draw another (spec 03 §6, spec 04 §4, T9.2)", () => {
    const icon = (id: string): QDDrawing => ({
      id,
      strokes: [
        [
          [0, 255],
          [0, id.length],
        ],
      ],
      width: 256,
      height: 256,
    });
    const set = (name: string) => ({
      prefix: name.toLowerCase(),
      name,
      author: "A",
      licence: "MIT",
      licenceUrl: "https://example.test",
    });
    const reply = {
      matched: true,
      word: "bell",
      category: "icons:bell",
      via: "icon",
      source: "icons",
      drawings: [icon("tabler:bell")],
      attribution: "Tabler",
      set: set("Tabler"),
      others: [
        { drawing: icon("mdi:bell"), attribution: "MDI", set: set("MDI") },
        { drawing: icon("game-icons:bell"), attribution: "Game", set: set("Game") },
      ],
    } satisfies AllDrawingsResponse;
    const pick = async (
      drawings: ReturnType<typeof source>,
      options?: { another?: boolean },
      word = "bell",
    ) => {
      const got = await drawings.get(word, options);
      if (!("matched" in got) || !got.matched) throw new Error(JSON.stringify(got));
      expect(got.choices).toBe(3);
      return [got.drawing.id, got.attribution];
    };
    const [first, second, third] = [
      ["tabler:bell", "Tabler"],
      ["mdi:bell", "MDI"],
      ["game-icons:bell", "Game"],
    ];

    beforeEach(() => {
      fetch.mockImplementation(async () => json(reply));
    });

    it("a turn starts with the first; another goes on in order and wraps, each with its credit", async () => {
      const drawings = source();
      expect(await pick(drawings)).toEqual(first);
      expect(await pick(drawings, { another: true })).toEqual(second);
      expect(await pick(drawings, { another: true })).toEqual(third);
      expect(await pick(drawings, { another: true })).toEqual(first);
      expect(await pick(drawings, { another: true })).toEqual(second);
      // The next turn with the word starts with the first again.
      expect(await pick(drawings)).toEqual(first);
      expect(await pick(drawings, { another: false })).toEqual(first);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("a restarted worker goes on from session storage", async () => {
      const drawings = source();
      await pick(drawings);
      await pick(drawings, { another: true });
      expect(await pick(source(), { another: true })).toEqual(third);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["not a list", {}],
      ["a drawing with one axis", [{ drawing: { strokes: [[[1]]] }, attribution: "a" }]],
      ["no credit", [{ drawing: icon("mdi:bell") }]],
    ])("others that aren't valid (%s) make the answer unexpected", async (_, others) => {
      fetch.mockImplementationOnce(async () => json({ ...reply, others }));
      expect(await source().get("bell")).toEqual({
        error: "The AutoSketch server sent an unexpected answer",
      });
      // Nor are they read back from session storage: the word is asked for again.
      const picks = {
        words: { bell: { category: "icons:bell", via: "icon" } },
        picks: { "icons:bell": { used: [], last: "tabler:bell" } },
      };
      const { drawings, attribution } = reply;
      session = memorySession({
        [VERSION_KEY]: data,
        [CATEGORIES_KEY]: { "icons:bell": { drawings, attribution, others } },
        [PICKS_KEY]: picks,
      });
      fetch.mockClear();
      expect(await pick(source())).toEqual(first);
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });

  it("another drawing of a Quick, Draw! word is the round's next: never the one just drawn", async () => {
    fetch.mockImplementation(async () => json(allReply("cat", 3)));
    const drawings = source();
    r = 0;
    const picked = await ids(drawings, "cat", 1);
    for (let i = 0; i < 8; i++) {
      const reply = await drawings.get("cat", { another: true });
      if (!("matched" in reply) || !reply.matched) throw new Error("no drawing");
      expect(reply.drawing.id).not.toBe(picked.at(-1));
      expect(reply.choices).toBe(3);
      picked.push(reply.drawing.id);
    }
    for (const round of [0, 3, 6]) {
      expect(new Set(picked.slice(round, round + 3)).size).toBe(3); // every drawing once a round
    }
  });

  it("gives up after timeoutMs (default FETCH_TIMEOUT_MS, 10 s)", async () => {
    expect(FETCH_TIMEOUT_MS).toBe(10_000);
    // AbortSignal.timeout runs on real timers, so a short timeout instead of fake ones.
    fetch.mockImplementationOnce(
      (_, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const started = Date.now();
    const drawings = createDrawingSource({ base: BASE, session, version, fetch, timeoutMs: 50 });
    expect(await drawings.get("cat")).toEqual({ error: "Couldn't reach the AutoSketch server" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(45);
  });

  it("spec 03 §6: all 30 drawings come up once before any repeats, at random", async () => {
    const drawings = source();
    const picked: string[] = [];
    for (const value of [0.9, 0.1, 0.5, 0.99, 0]) {
      r = value;
      picked.push(...(await ids(drawings, "cat", 6)));
    }
    expect(new Set(picked)).toEqual(new Set(drawingsOf("cat").map((d) => d.id)));
    expect(picked).not.toEqual([...picked].sort()); // not in order
    expect(fetch).toHaveBeenCalledTimes(1);

    // The next round: all 30 again.
    const next = await ids(drawings, "cat", 30);
    expect(new Set(next).size).toBe(30);
  });

  it("a new round doesn't start with the drawing just drawn", async () => {
    const drawings = source();
    r = 0; // picks 0, 1, …, 29
    expect((await ids(drawings, "cat", 30)).at(-1)).toBe("cat-29");
    r = 0.9999; // the highest unused: 29, just drawn, would come again
    const round2 = await ids(drawings, "cat", 30);
    expect(round2[0]).toBe("cat-0");
    expect(new Set(round2).size).toBe(30); // 29 still comes up later in the round
  });

  it("a category with one drawing gives it every time", async () => {
    fetch.mockImplementationOnce(async () => json(allReply("dot", 1)));
    expect(await ids(source(), "dot", 3)).toEqual(["dot-0", "dot-0", "dot-0"]);
  });

  it("knows a word again by its normalized form, without fetching", async () => {
    const drawings = source();
    await drawings.get("Cat");
    const reply = await drawings.get("  cat ");
    expect(reply).toMatchObject({ matched: true, word: "  cat ", category: "cat" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("another word for a cached category keeps its round going", async () => {
    const drawings = source();
    r = 0;
    const first = await ids(drawings, "cat", 10);
    const viaPlural = await drawings.get("cats"); // a new word: asked once, to learn its category
    expect(viaPlural).toMatchObject({
      matched: true,
      word: "cats",
      category: "cat",
      via: "plural",
    });
    const rest = await ids(drawings, "kitten", 19);
    const all = [...first, (viaPlural as { drawing: QDDrawing }).drawing.id, ...rest];
    expect(new Set(all).size).toBe(30);
    expect(fetch).toHaveBeenCalledTimes(3);
    // Emptied for the API's data, then the drawings are stored once.
    expect(session.writes[CATEGORIES_KEY]).toBe(2);
  });

  it("a restarted worker continues the round from session storage, without fetching", async () => {
    const before = await ids(source(), "cat", 12);
    expect(Object.keys(session.items[CATEGORIES_KEY] as object)).toEqual(["cat"]);

    const after = await ids(source(), "cat", 18);
    expect(new Set([...before, ...after]).size).toBe(30);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reads session storage once, also for requests made at the same time", async () => {
    const drawings = source();
    await Promise.all([drawings.get("cat"), drawings.get("dog")]);
    await drawings.get("sun");
    expect(session.reads).toBe(1);
    expect(Object.keys(session.items[CATEGORIES_KEY] as object).sort()).toEqual([
      "cat",
      "dog",
      "sun",
    ]);
  });

  it("leaves out what isn't valid in session storage", async () => {
    session = memorySession({
      [VERSION_KEY]: data,
      [CATEGORIES_KEY]: {
        cat: { drawings: [{ strokes: [[[1, 2]]] }], attribution: ATTRIBUTION }, // one axis
        dog: { drawings: drawingsOf("dog"), attribution: ATTRIBUTION },
        sun: { drawings: drawingsOf("sun"), attribution: ATTRIBUTION },
        empty: { drawings: [], attribution: ATTRIBUTION },
      },
      [PICKS_KEY]: {
        words: {
          cat: { category: "cat", via: "exact" },
          dog: { category: "dog", via: "exact" },
          sun: { category: "sun", via: "exact" },
          moon: { category: "moon", via: "exact" }, // no such category
          empty: { category: "empty", via: "exact" },
          xylophone: { reason: "no-category" },
          bad: { reason: "maybe" },
        },
        picks: {
          dog: {
            used: drawingsOf("dog").flatMap((d) => (d.id === "dog-3" ? [] : d.id)),
            last: "dog-7",
          },
          sun: { used: ["sun-29", 99], last: 4 }, // not all ids: start over
        },
      },
    });
    const drawings = source();
    expect(await ids(drawings, "dog", 1)).toEqual(["dog-3"]);
    expect(await drawings.get("xylophone")).toEqual({
      matched: false,
      word: "xylophone",
      reason: "no-category",
    });
    expect(fetch).not.toHaveBeenCalled();
    r = 0.9999;
    expect(await ids(drawings, "sun", 1)).toEqual(["sun-29"]);
    for (const word of ["cat", "moon", "empty", "bad"]) {
      expect(await drawings.get(word)).toMatchObject({ matched: true, category: word });
    }
    expect(fetch.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("word"))).toEqual([
      "cat",
      "moon",
      "empty",
      "bad",
    ]);
  });

  it(`keeps the newest ${CATEGORY_CACHE_LIMIT} categories, and drops the words of the oldest`, async () => {
    const drawings = source();
    for (let i = 0; i <= CATEGORY_CACHE_LIMIT; i++) await drawings.get(`thing ${i}`);
    const kept = Object.keys(session.items[CATEGORIES_KEY] as object);
    expect(kept).toHaveLength(CATEGORY_CACHE_LIMIT);
    expect(kept).not.toContain("thing 0");
    expect(kept).toContain(`thing ${CATEGORY_CACHE_LIMIT}`);
    const words = Object.keys((session.items[PICKS_KEY] as { words: object }).words);
    expect(words).not.toContain("thing 0");
    await drawings.get("thing 0");
    expect(fetch).toHaveBeenCalledTimes(CATEGORY_CACHE_LIMIT + 2);
  });

  it(`keeps the newest ${WORD_CACHE_LIMIT} words`, async () => {
    fetch.mockImplementation(async (input) =>
      json({
        matched: false,
        word: new URL(String(input)).searchParams.get("word"),
        reason: "no-category",
      }),
    );
    const drawings = source();
    for (let i = 0; i <= WORD_CACHE_LIMIT; i++) await drawings.get(`word ${i}`);
    const words = Object.keys((session.items[PICKS_KEY] as { words: object }).words);
    expect(words).toHaveLength(WORD_CACHE_LIMIT);
    expect(words).not.toContain("word 0");
    await drawings.get(`word ${WORD_CACHE_LIMIT}`);
    await drawings.get("word 0");
    expect(fetch).toHaveBeenCalledTimes(WORD_CACHE_LIMIT + 2);
  });

  it("caches a no-match, and echoes the word as asked each time", async () => {
    fetch.mockResolvedValueOnce(json({ matched: false, word: "xylophone", reason: "no-category" }));
    const drawings = source();
    expect(await drawings.get("xylophone")).toEqual({
      matched: false,
      word: "xylophone",
      reason: "no-category",
    });
    expect(await drawings.get(" Xylophone")).toEqual({
      matched: false,
      word: " Xylophone",
      reason: "no-category",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("caches unsupported-language too", async () => {
    fetch.mockResolvedValueOnce(json({ matched: false, reason: "unsupported-language" }));
    const drawings = source();
    for (let i = 0; i < 2; i++) {
      expect(await drawings.get("chat")).toEqual({
        matched: false,
        reason: "unsupported-language",
      });
    }
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "HTTP 400 (word empty or too long)",
      () => json({ error: "word-too-long" }, 400),
      { matched: false, word: "w", reason: "no-category" },
    ],
    [
      "HTTP 429",
      () => json({ error: "rate-limited" }, 429),
      { error: "The AutoSketch server is busy; try again in a minute" },
    ],
    [
      "HTTP 503",
      () => new Response("down", { status: 503 }),
      { error: "The AutoSketch server answered HTTP 503" },
    ],
    [
      "a body that isn't JSON",
      () => new Response("<html>", { status: 200 }),
      { error: "The AutoSketch server sent an unexpected answer" },
    ],
    [
      "one drawing (the reply without all=1)",
      () =>
        json({
          matched: true,
          word: "w",
          category: "w",
          via: "exact",
          drawing: drawingsOf("w")[0],
          attribution: ATTRIBUTION,
        }),
      { error: "The AutoSketch server sent an unexpected answer" },
    ],
    [
      "a drawing with one axis",
      () => json({ ...allReply("w"), drawings: [{ id: "1", strokes: [[[1, 2]]] }] }),
      { error: "The AutoSketch server sent an unexpected answer" },
    ],
    [
      "no drawings",
      () => json({ ...allReply("w"), drawings: [] }),
      { error: "The AutoSketch server sent an unexpected answer" },
    ],
    [
      "no attribution",
      () => json({ ...allReply("w"), attribution: undefined }),
      { error: "The AutoSketch server sent an unexpected answer" },
    ],
    [
      "an unknown no-match reason",
      () => json({ matched: false, word: "w", reason: "maybe" }),
      { error: "The AutoSketch server sent an unexpected answer" },
    ],
    [
      "a network error",
      () => Promise.reject(new TypeError("Failed to fetch")),
      { error: "Couldn't reach the AutoSketch server" },
    ],
  ])("%s", async (_, respond, expected) => {
    fetch.mockImplementationOnce(async () => respond());
    const drawings = source();
    expect(await drawings.get("w")).toEqual(expected);
    // Errors aren't cached, so the next turn asks again; a no-match is.
    const cached = !("error" in expected);
    expect(await drawings.get("w")).toMatchObject(cached ? expected : { matched: true });
    expect(fetch).toHaveBeenCalledTimes(cached ? 1 : 2);
  });

  it("empties the cache as soon as the API has other data, also after a restart", async () => {
    const drawings = source();
    r = 0;
    expect(await ids(drawings, "cat", 2)).toEqual(["cat-0", "cat-1"]);
    await drawings.get("dog");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(session.items[VERSION_KEY]).toBe("data-1");

    // cat-0 is taken out of the data.
    data = "data-2";
    fetch.mockImplementation(async () =>
      json({ ...allReply("cat"), drawings: drawingsOf("cat").slice(1) }),
    );
    expect(await drawings.known("cat")).toBeNull();
    expect(session.items[CATEGORIES_KEY]).toEqual({});
    expect(await ids(drawings, "cat", 29)).not.toContain("cat-0");
    expect(await drawings.known("dog")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(session.items[VERSION_KEY]).toBe("data-2");

    expect(await source().known("cat")).toEqual({ drawable: true, source: "quickdraw" });
    data = "data-3";
    expect(await source().known("cat")).toBeNull();
  });

  it("keeps the cache while the API can't say what its data is", async () => {
    const drawings = source();
    await drawings.get("cat");
    data = null;
    await drawings.get("cat");
    expect(await source().known("cat")).toEqual({ drawable: true, source: "quickdraw" });
    data = "data-1";
    await drawings.get("cat");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("Draw another goes on with the turn's pictures, and doesn't ask", async () => {
    const drawings = source();
    r = 0;
    await drawings.get("cat");
    expect(version.current).toHaveBeenCalledTimes(1);
    data = "data-2";
    expect(await drawings.get("cat", { another: true })).toMatchObject({
      drawing: { id: "cat-1" },
    });
    expect(version.current).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("still answers when session storage fails, without repeats", async () => {
    session.failing = true;
    const drawings = source();
    expect(new Set(await ids(drawings, "cat", 30)).size).toBe(30); // from memory
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("createStatusStore", () => {
  it("keeps the latest status, mirrored to session storage", async () => {
    const session = memorySession();
    const store = createStatusStore(session);
    expect(await store.get()).toEqual({ kind: "off" }); // nothing reported yet
    await store.set({ kind: "drawing", word: "cat", progress: 0.5 });
    expect(await store.get()).toEqual({ kind: "drawing", word: "cat", progress: 0.5 });
    expect(session.items[STATUS_KEY]).toEqual({ kind: "drawing", word: "cat", progress: 0.5 });

    expect(await createStatusStore(session).get()).toEqual({
      kind: "drawing",
      word: "cat",
      progress: 0.5,
    });
  });

  it("works from memory when session storage fails", async () => {
    const session = memorySession();
    session.failing = true;
    const store = createStatusStore(session);
    expect(await store.get()).toEqual({ kind: "off" });
    await store.set({ kind: "idle" });
    expect(await store.get()).toEqual({ kind: "idle" });
  });

  it("ignores a stored value that isn't a status", async () => {
    const store = createStatusStore(memorySession({ [STATUS_KEY]: "drawing" }));
    expect(await store.get()).toEqual({ kind: "off" });
  });
});

describe("createMessageHandler", () => {
  const status = createStatusStore(memorySession());
  it("answers our five messages and leaves anything else alone", async () => {
    const one = (word: string): TurnDrawing => ({
      matched: true,
      word,
      category: "cat",
      via: "exact",
      source: "quickdraw",
      drawing: drawingsOf("cat")[0]!,
      attribution: ATTRIBUTION,
      choices: 30,
    });
    const drawings = {
      get: vi.fn<DrawingSource["get"]>(async (word) => one(word)),
    };
    const resolved: ResolveReply = {
      results: [{ word: "cat", drawable: true, source: "quickdraw" }],
    };
    const words = { resolve: vi.fn(async () => resolved) };
    const missed = { add: vi.fn(async () => {}), clear: vi.fn(async () => {}) };
    const handle = createMessageHandler({ drawings, words, status, missed });

    expect(await handle({ type: "GET_DRAWING", word: "cat" })).toEqual(one("cat"));
    expect(await handle({ type: "GET_DRAWING", word: "cat", another: true })).toEqual(one("cat"));
    expect(drawings.get.mock.calls).toEqual([
      ["cat", { another: false }],
      ["cat", { another: true }],
    ]);
    const scene = { width: 400, height: 600, brush: 10, alone: true } as const;
    await handle({ type: "GET_DRAWING", word: "cat", scene });
    expect(drawings.get).toHaveBeenLastCalledWith("cat", { another: false, scene });
    expect(await handle({ type: "CLEAR_MISSED_WORDS" })).toEqual({ ok: true });
    expect(missed.clear).toHaveBeenCalledTimes(1);
    expect(await handle({ type: "RESOLVE_WORDS", words: ["cat"] })).toEqual(resolved);
    expect(words.resolve).toHaveBeenCalledWith(["cat"]);
    expect(await handle({ type: "STATUS", status: { kind: "idle" } })).toBeUndefined();
    expect(await handle({ type: "GET_STATUS" })).toEqual({ kind: "idle" });
    for (const other of [
      null,
      "GET_STATUS",
      { type: "OTHER" },
      { type: "DRAW_ANOTHER" }, // ours, but the other way round
      { type: "GET_DRAWING" },
      { type: "GET_DRAWING", word: "cat", another: "yes" },
      { type: "GET_DRAWING", word: "cat", scene: true },
      { type: "GET_DRAWING", word: "cat", scene: { width: 800, height: 600 } },
      { type: "GET_DRAWING", word: "cat", scene: { width: 800, height: 0, brush: 10 } },
      { type: "GET_DRAWING", word: "cat", scene: { width: 1e9, height: 600, brush: 10 } },
      { type: "GET_DRAWING", word: "cat", scene: { width: 800, height: 600, brush: 11 } },
      {
        type: "GET_DRAWING",
        word: "cat",
        scene: { width: 800, height: 600, brush: 10, alone: false },
      },
      { type: "RESOLVE_WORDS" },
      { type: "RESOLVE_WORDS", words: "cat" },
      { type: "RESOLVE_WORDS", words: ["cat", 1] },
      {
        type: "STATUS",
        status: "idle",
      },
      {
        type: "STATUS",
        status: {},
      },
    ]) {
      expect(handle(other)).toBeUndefined();
    }
  });

  it("turns a failure into an error reply", async () => {
    const drawings = { get: vi.fn(() => Promise.reject(new Error("boom"))) };
    const words = { resolve: vi.fn(() => Promise.reject(new Error("bang"))) };
    const missed = {
      add: vi.fn(async () => {}),
      clear: vi.fn(() => Promise.reject(new Error("full"))),
    };
    const handle = createMessageHandler({ drawings, words, status, missed });
    expect(await handle({ type: "GET_DRAWING", word: "cat" })).toEqual({
      error: "AutoSketch couldn't get a drawing: boom",
    });
    expect(await handle({ type: "RESOLVE_WORDS", words: ["cat"] })).toEqual({
      error: "AutoSketch couldn't check the words: bang",
    });
    expect(await handle({ type: "CLEAR_MISSED_WORDS" })).toEqual({
      error: "AutoSketch couldn't clear the list: full",
    });
    expect(missed.add).not.toHaveBeenCalled();
  });
});

describe("background entrypoint", () => {
  // The fake browser has no action.setIcon or commands (they throw "not implemented").
  let setIcon: ReturnType<typeof stubSetIcon>;
  let commandListeners: ((command: string, tab?: { id?: number }) => void)[];
  beforeEach(() => {
    fakeBrowser.reset();
    vi.unstubAllGlobals();
    setIcon = stubSetIcon();
    commandListeners = [];
    vi.spyOn(fakeBrowser.commands.onCommand, "addListener").mockImplementation((listener) => {
      commandListeners.push(listener as (command: string, tab?: { id?: number }) => void);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const HEALTH = { ok: true, dataHash: "a", iconsHash: "b", scenesHash: "c" };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const badge = () => fakeBrowser.action.getBadgeText({});
  const lastIcon = () => setIcon.mock.calls.at(-1)?.[0];

  it("answers GET_DRAWING through the API and STATUS / GET_STATUS through session storage", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
      String(input).endsWith("/api/health") ? json(HEALTH) : json(allReply("cat")),
    );
    vi.stubGlobal("fetch", fetch);
    background.main();
    await flush();
    expect(fetch).not.toHaveBeenCalled(); // only once a word is asked for

    expect(await sendMessage({ type: "GET_DRAWING", word: "cat" })).toMatchObject({
      matched: true,
      category: "cat",
      drawing: { width: 256 },
    });
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `${DEFAULT_API_BASE}/api/health`,
      `${DEFAULT_API_BASE}/api/v1/drawing?word=cat&all=1&scene=1`,
    ]);
    expect(await fakeBrowser.storage.session.get(VERSION_KEY)).toEqual({ [VERSION_KEY]: "a,b,c" });

    const drawing: Status = { kind: "drawing", word: "cat", progress: 0.25 };
    await sendMessage({ type: "STATUS", status: drawing });
    expect(await sendMessage({ type: "GET_STATUS" })).toEqual(drawing);
    expect(await fakeBrowser.storage.session.get(STATUS_KEY)).toEqual({ [STATUS_KEY]: drawing });
    vi.unstubAllGlobals();
  });

  it("answers RESOLVE_WORDS from the drawing cache, then GET /api/v1/resolve for the rest", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/health") return json(HEALTH);
      if (url.pathname === "/api/v1/drawing") return json(allReply("cat"));
      return json({ results: [{ word: "puppet", drawable: false, source: null }] });
    });
    vi.stubGlobal("fetch", fetch);
    background.main();

    await sendMessage({ type: "GET_DRAWING", word: "cat" });
    expect(await sendMessage({ type: "RESOLVE_WORDS", words: ["cat", "puppet"] })).toEqual({
      results: [
        { word: "cat", drawable: true, source: "quickdraw" },
        { word: "puppet", drawable: false, source: null },
      ],
    });
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `${DEFAULT_API_BASE}/api/health`, // once: the second request comes right after
      `${DEFAULT_API_BASE}/api/v1/drawing?word=cat&all=1&scene=1`,
      `${DEFAULT_API_BASE}/api/v1/resolve?words=puppet`,
    ]);
    vi.unstubAllGlobals();
  });

  it("on start, the badge and icon show the stored switch: OFF", async () => {
    background.main();
    await flush();
    expect(await badge()).toBe("");
    expect(lastIcon()).toEqual({ path: iconPaths(false) });
  });

  it("on start, the badge and icon show the stored switch: ON", async () => {
    await writeSettings({ enabled: true });
    background.main();
    await flush();
    expect(await badge()).toBe("ON");
    expect(await fakeBrowser.action.getBadgeBackgroundColor({})).toEqual([34, 197, 94, 255]);
    expect(lastIcon()).toEqual({ path: iconPaths(true) });
  });

  it("the badge follows the switch; OFF also sets the status to off", async () => {
    background.main();
    await flush();
    await sendMessage({ type: "STATUS", status: { kind: "idle" } });
    await writeSettings({ enabled: true });
    await flush();
    expect(await badge()).toBe("ON");
    expect(lastIcon()).toEqual({ path: iconPaths(true) });
    expect(await sendMessage({ type: "GET_STATUS" })).toEqual({ kind: "idle" });

    await writeSettings({ enabled: false });
    await flush();
    expect(await badge()).toBe("");
    expect(lastIcon()).toEqual({ path: iconPaths(false) });
    expect(await sendMessage({ type: "GET_STATUS" })).toEqual({ kind: "off" });
  });

  it("a change while the start-up read is slow wins over that read", async () => {
    const get = vi.spyOn(fakeBrowser.storage.sync, "get");
    let release!: () => void;
    get.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return { [SETTINGS_KEY]: { enabled: false } }; // what was stored when the worker started
    });
    background.main();
    await writeSettings({ enabled: true });
    await flush();
    expect(await badge()).toBe("ON");
    release();
    await flush();
    expect(await badge()).toBe("ON");
    expect(lastIcon()).toEqual({ path: iconPaths(true) });
  });

  it("the keyboard command flips the switch; other commands do nothing", async () => {
    background.main();
    expect(commandListeners).toHaveLength(1);
    const [onCommand] = commandListeners;
    onCommand!(TOGGLE_COMMAND);
    await flush();
    expect((await readSettings()).enabled).toBe(true);
    expect(await badge()).toBe("ON");
    onCommand!("_execute_action");
    await flush();
    expect((await readSettings()).enabled).toBe(true);
    onCommand!(TOGGLE_COMMAND);
    await flush();
    expect((await readSettings()).enabled).toBe(false);
    expect(await badge()).toBe("");
  });

  it("draw-another goes to the tab it was pressed in, and doesn't touch the switch (T9.2)", async () => {
    const sent: unknown[][] = [];
    const restore = replace(fakeBrowser.tabs, "sendMessage", async (...args: unknown[]) => {
      sent.push(args);
    });
    try {
      background.main();
      commandListeners[0]!(ANOTHER_COMMAND, { id: 7 });
      commandListeners[0]!(ANOTHER_COMMAND); // no tab: a window without one
      commandListeners[0]!(ANOTHER_COMMAND, {});
      await flush();
      expect(sent).toEqual([[7, { type: "DRAW_ANOTHER" }]]);
      expect((await readSettings()).enabled).toBe(false);
    } finally {
      restore();
    }
  });

  it("draw-another on a page where nobody listens is dropped (no unhandled rejection)", async () => {
    const restore = replace(fakeBrowser.tabs, "sendMessage", () =>
      Promise.reject(new Error("Could not establish connection. Receiving end does not exist.")),
    );
    try {
      background.main();
      commandListeners[0]!(ANOTHER_COMMAND, { id: 7 });
      await flush();
      expect(await sendMessage({ type: "GET_STATUS" })).toEqual({ kind: "off" });
    } finally {
      restore();
    }
  });

  it("T6.1: a toggle that can't be saved shows as an error status", async () => {
    background.main();
    vi.spyOn(fakeBrowser.storage.sync, "set").mockRejectedValueOnce(new Error("quota"));
    commandListeners[0]!(TOGGLE_COMMAND);
    await flush();
    expect(await sendMessage({ type: "GET_STATUS" })).toEqual({
      kind: "error",
      message: "AutoSketch couldn't switch on or off: quota",
    });
    expect(toggleFailed("x")).toBe("AutoSketch couldn't switch on or off: x");
  });

  it("T6.1: a failed start-up read or welcome tab is dropped (no unhandled rejection)", async () => {
    vi.spyOn(fakeBrowser.storage.sync, "get").mockRejectedValueOnce(new Error("storage broke"));
    const restore = replace(fakeBrowser.tabs, "create", () =>
      Promise.reject(new Error("no window")),
    );
    try {
      background.main();
      await fakeBrowser.runtime.onInstalled.trigger({ reason: "install" });
      await flush();
      expect(setIcon).not.toHaveBeenCalled(); // the manifest's grey default stays
    } finally {
      restore();
    }
  });

  it("opens the welcome page on install, not on update or a browser update", async () => {
    const create = vi.spyOn(fakeBrowser.tabs, "create");
    background.main();
    await fakeBrowser.runtime.onInstalled.trigger({ reason: "update", previousVersion: "0.0.9" });
    await fakeBrowser.runtime.onInstalled.trigger({ reason: "chrome_update" });
    expect(create).not.toHaveBeenCalled();
    await fakeBrowser.runtime.onInstalled.trigger({ reason: "install" });
    expect(create.mock.calls).toEqual([
      [{ url: "chrome-extension://test-extension-id/welcome.html" }],
    ]);
    expect(WELCOME_PATH).toBe("/welcome.html");
    // Installing leaves the switch OFF (spec 05 §4).
    expect((await readSettings()).enabled).toBe(false);
  });
});
