// T4.6: the background worker's GET_DRAWING with its session cache, the status store and the
// message handler (docs/specs/01-architecture.md, spec 04 §4), with a fake fetch.
import type { DrawingResponse, Status } from "@autosketch/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { DEFAULT_API_BASE, resolveApiBase } from "../src/api-base";
import {
  createDrawingSource,
  DRAWING_CACHE_KEY,
  DRAWING_CACHE_LIMIT,
  FETCH_TIMEOUT_MS,
  type SessionArea,
} from "../src/background/drawings";
import { createMessageHandler } from "../src/background/handler";
import { createStatusStore, STATUS_KEY } from "../src/background/status";
import background from "../src/entrypoints/background";
import { sendMessage } from "../src/messaging";

const BASE = "https://api.test";

function cat(word = "cat"): DrawingResponse {
  return {
    matched: true,
    word,
    category: "cat",
    via: "exact",
    drawing: {
      id: "1",
      strokes: [
        [
          [0, 255],
          [0, 255],
        ],
      ],
      width: 256,
      height: 256,
    },
    attribution: "Quick, Draw! by Google, CC BY 4.0",
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** An in-memory session area that can be made to fail. */
function memorySession(initial: Record<string, unknown> = {}) {
  const items: Record<string, unknown> = structuredClone(initial);
  const area = {
    items,
    failing: false,
    reads: 0,
    async get(key: string) {
      area.reads += 1;
      if (area.failing) throw new Error("storage unavailable");
      return key in items ? { [key]: structuredClone(items[key]) } : {};
    },
    async set(next: Record<string, unknown>) {
      if (area.failing) throw new Error("storage unavailable");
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

  beforeEach(() => {
    session = memorySession();
    fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const word = new URL(String(input)).searchParams.get("word") ?? "";
      return json(cat(word));
    });
  });

  const source = () => createDrawingSource({ base: BASE, session, fetch });

  it("asks spec 04's endpoint with the word URL-encoded, and a timeout", async () => {
    const reply = await source().get("ice cream & cone");
    expect(reply).toEqual(cat("ice cream & cone"));
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${BASE}/api/v1/drawing?word=ice%20cream%20%26%20cone`);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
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
    const reply = await createDrawingSource({ base: BASE, session, fetch, timeoutMs: 50 }).get(
      "cat",
    );
    expect(reply).toEqual({ error: "Couldn't reach the AutoSketch server" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(45);
  });

  it("answers a word seen before from the cache, by its normalized form", async () => {
    const drawings = source();
    const first = await drawings.get("Cat");
    expect(await drawings.get("  cat ")).toEqual(first);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the cache in session storage, for a restarted worker", async () => {
    await source().get("cat");
    expect(Object.keys(session.items[DRAWING_CACHE_KEY] as object)).toEqual(["cat"]);

    const restarted = source();
    expect(await restarted.get("cat")).toEqual(cat("cat"));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reads session storage once, also for requests made at the same time", async () => {
    const drawings = source();
    await Promise.all([drawings.get("cat"), drawings.get("dog")]);
    await drawings.get("sun");
    expect(session.reads).toBe(1);
    expect(Object.keys(session.items[DRAWING_CACHE_KEY] as object).sort()).toEqual([
      "cat",
      "dog",
      "sun",
    ]);
  });

  it("ignores entries in session storage that aren't drawings", async () => {
    session = memorySession({ [DRAWING_CACHE_KEY]: { cat: { matched: true }, dog: cat("dog") } });
    const drawings = source();
    expect(await drawings.get("dog")).toEqual(cat("dog"));
    expect(await drawings.get("cat")).toEqual(cat("cat"));
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `${BASE}/api/v1/drawing?word=cat`,
    ]);
  });

  it(`keeps the newest ${DRAWING_CACHE_LIMIT} words`, async () => {
    const drawings = source();
    for (let i = 0; i <= DRAWING_CACHE_LIMIT; i++) await drawings.get(`word ${i}`);
    const kept = Object.keys(session.items[DRAWING_CACHE_KEY] as object);
    expect(kept).toHaveLength(DRAWING_CACHE_LIMIT);
    expect(kept).not.toContain("word 0");
    expect(kept).toContain(`word ${DRAWING_CACHE_LIMIT}`);
    await drawings.get("word 0");
    expect(fetch).toHaveBeenCalledTimes(DRAWING_CACHE_LIMIT + 2);
  });

  it("caches a no-match too", async () => {
    const noMatch: DrawingResponse = { matched: false, word: "xylophone", reason: "no-category" };
    fetch.mockResolvedValueOnce(json(noMatch));
    const drawings = source();
    expect(await drawings.get("xylophone")).toEqual(noMatch);
    expect(await drawings.get("xylophone")).toEqual(noMatch);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "HTTP 400 (word empty or too long)",
      () => json({ error: "word-too-long" }, 400),
      {
        matched: false,
        word: "w",
        reason: "no-category",
      },
    ],
    [
      "HTTP 429",
      () => json({ error: "rate-limited" }, 429),
      {
        error: "The AutoSketch server is busy; try again in a minute",
      },
    ],
    [
      "HTTP 503",
      () => new Response("down", { status: 503 }),
      {
        error: "The AutoSketch server answered HTTP 503",
      },
    ],
    [
      "a body that isn't JSON",
      () => new Response("<html>", { status: 200 }),
      {
        error: "The AutoSketch server sent an unexpected answer",
      },
    ],
    [
      "JSON of the wrong shape",
      () => json({ matched: true, word: "w", drawing: { strokes: [[[1, 2]]] } }), // one axis
      {
        error: "The AutoSketch server sent an unexpected answer",
      },
    ],
    [
      "a network error",
      () => Promise.reject(new TypeError("Failed to fetch")),
      {
        error: "Couldn't reach the AutoSketch server",
      },
    ],
  ])("%s", async (_, respond, expected) => {
    fetch.mockImplementationOnce(async () => respond());
    const drawings = source();
    expect(await drawings.get("w")).toEqual(expected);
    // Errors aren't cached, so the next turn asks again; a no-match is.
    const cached = !("error" in expected);
    expect(await drawings.get("w")).toEqual(cached ? expected : cat("w"));
    expect(fetch).toHaveBeenCalledTimes(cached ? 1 : 2);
  });

  it("still answers when session storage fails", async () => {
    session.failing = true;
    const drawings = source();
    expect(await drawings.get("cat")).toEqual(cat("cat"));
    expect(await drawings.get("cat")).toEqual(cat("cat")); // from memory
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
  it("answers our three messages and leaves anything else alone", async () => {
    const drawings = { get: vi.fn(async (word: string) => cat(word)) };
    const handle = createMessageHandler({ drawings, status });

    expect(await handle({ type: "GET_DRAWING", word: "cat" })).toEqual(cat("cat"));
    expect(await handle({ type: "STATUS", status: { kind: "idle" } })).toBeUndefined();
    expect(await handle({ type: "GET_STATUS" })).toEqual({ kind: "idle" });
    for (const other of [
      null,
      "GET_STATUS",
      { type: "OTHER" },
      { type: "GET_DRAWING" },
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
    const handle = createMessageHandler({ drawings, status });
    expect(await handle({ type: "GET_DRAWING", word: "cat" })).toEqual({
      error: "AutoSketch couldn't get a drawing: boom",
    });
  });
});

describe("background entrypoint", () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.unstubAllGlobals();
  });

  it("answers GET_DRAWING through the API and STATUS / GET_STATUS through session storage", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json(cat()));
    vi.stubGlobal("fetch", fetch);
    background.main();

    expect(await sendMessage({ type: "GET_DRAWING", word: "cat" })).toEqual(cat());
    expect(String(fetch.mock.calls[0]![0])).toBe(`${DEFAULT_API_BASE}/api/v1/drawing?word=cat`);

    const drawing: Status = { kind: "drawing", word: "cat", progress: 0.25 };
    await sendMessage({ type: "STATUS", status: drawing });
    expect(await sendMessage({ type: "GET_STATUS" })).toEqual(drawing);
    expect(await fakeBrowser.storage.session.get(STATUS_KEY)).toEqual({ [STATUS_KEY]: drawing });
    vi.unstubAllGlobals();
  });
});
