// T8.6: the missed-words list (docs/specs/07-word-choice.md §7): the background's store in
// chrome.storage.local, and what the message handler records in it.
import type { GetDrawingReply, ResolveReply, TurnDrawing } from "@autosketch/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMessageHandler } from "../src/background/handler";
import {
  createMissedWordsStore,
  MISSED_KEY,
  type LocalArea,
  type MissedWordsStore,
} from "../src/background/missed";
import { createStatusStore } from "../src/background/status";

/** An in-memory local area that can be made to fail or to answer slowly. */
function memoryArea() {
  const items: Record<string, unknown> = {};
  const area = {
    items,
    failing: false,
    async get(keys: string | string[]) {
      if (area.failing) throw new Error("storage unavailable");
      const wanted = typeof keys === "string" ? [keys] : keys;
      const read = Object.fromEntries(
        wanted.filter((key) => key in items).map((key) => [key, structuredClone(items[key])]),
      );
      // Answered later, with what was there when asked: overlapping writes would lose updates.
      await new Promise((resolve) => setTimeout(resolve, 1));
      return read;
    },
    async set(next: Record<string, unknown>) {
      if (area.failing) throw new Error("storage unavailable");
      Object.assign(items, structuredClone(next));
    },
  } satisfies LocalArea & Record<string, unknown>;
  return area;
}

let local: ReturnType<typeof memoryArea>;
let clock: number;
let store: MissedWordsStore;

beforeEach(() => {
  local = memoryArea();
  clock = 1_000;
  store = createMissedWordsStore({ local, now: () => clock });
});

describe("createMissedWordsStore", () => {
  it("stores { version: 1, words } newest first, de-duplicated by normalized word", async () => {
    await store.add([{ word: "puppet", turn: false }]);
    clock = 2_000;
    await store.add([{ word: "Wales", turn: true }]);
    clock = 3_000;
    await store.add([{ word: "Puppet ", turn: false }]);
    expect(local.items[MISSED_KEY]).toEqual({
      version: 1,
      words: [
        { word: "Puppet", count: 2, lastAt: 3_000, turn: false },
        { word: "Wales", count: 1, lastAt: 2_000, turn: true },
      ],
    });
    expect(await store.list()).toEqual((local.items[MISSED_KEY] as { words: unknown }).words);
  });

  it("runs writes one after another, so misses recorded at once all land", async () => {
    await Promise.all([
      store.add([{ word: "a1", turn: false }]),
      store.add([{ word: "b2", turn: true }]),
      store.add([{ word: "a1", turn: false }]),
    ]);
    expect((await store.list()).map(({ word, count }) => [word, count])).toEqual([
      ["a1", 2],
      ["b2", 1],
    ]);
  });

  it("skips a joined Combination word and words with no letters or digits", async () => {
    await store.add([
      { word: "eye+baseball bat", turn: true },
      { word: "?!", turn: false },
    ]);
    expect(local.items[MISSED_KEY]).toBeUndefined();
    expect(await store.list()).toEqual([]);
  });

  it("clear empties the list", async () => {
    await store.add([{ word: "puppet", turn: true }]);
    await store.clear();
    expect(local.items[MISSED_KEY]).toEqual({ version: 1, words: [] });
  });

  it("a failed write rejects without stopping the next one", async () => {
    local.failing = true;
    await expect(store.add([{ word: "puppet", turn: true }])).rejects.toThrow(
      "storage unavailable",
    );
    local.failing = false;
    await store.add([{ word: "run", turn: false }]);
    expect((await store.list()).map(({ word }) => word)).toEqual(["run"]);
  });
});

describe("what the handler records (spec 07 §7)", () => {
  let drawing: (word: string) => Promise<GetDrawingReply>;
  let resolved: (words: readonly string[]) => Promise<ResolveReply>;
  const status = createStatusStore({ get: async () => ({}), set: async () => {} });
  const handler = () =>
    createMessageHandler({
      drawings: { get: (word) => drawing(word) },
      words: { resolve: (words) => resolved(words) },
      status,
      missed: store,
    });
  const matched = (word: string): TurnDrawing => ({
    matched: true,
    word,
    category: "cat",
    via: "exact",
    source: "quickdraw",
    drawing: { id: "1", strokes: [[[0], [0]]], width: 256, height: 256 },
    attribution: "a",
    choices: 1,
  });
  const words = async () => (await store.list()).map(({ word, turn }) => [word, turn]);

  it("a turn word with no drawing, as a turn word", async () => {
    drawing = async (word) => ({ matched: false, word, reason: "no-category" });
    const reply = await handler()({ type: "GET_DRAWING", word: "puppet" });
    expect(reply).toEqual({ matched: false, word: "puppet", reason: "no-category" });
    expect(await words()).toEqual([["puppet", true]]);
  });

  it("a Combination part with no drawing counts as a turn word; the joined word never", async () => {
    drawing = async (word) => ({ matched: false, word, reason: "no-category" });
    await handler()({ type: "GET_DRAWING", word: "baseball bat" });
    await handler()({ type: "GET_DRAWING", word: "eye+baseball bat" });
    expect(await words()).toEqual([["baseball bat", true]]);
  });

  it("not a drawn word, another language or an error", async () => {
    drawing = async (word) => matched(word);
    await handler()({ type: "GET_DRAWING", word: "cat" });
    drawing = async () => ({ matched: false, reason: "unsupported-language" });
    await handler()({ type: "GET_DRAWING", word: "Katze" });
    drawing = async () => ({ error: "Couldn't reach the AutoSketch server" });
    await handler()({ type: "GET_DRAWING", word: "puppet" });
    drawing = () => Promise.reject(new Error("boom"));
    await handler()({ type: "GET_DRAWING", word: "run" });
    expect(await words()).toEqual([]);
  });

  it("offered words that aren't drawable, as offered words; drawable ones and errors not", async () => {
    resolved = async (list) => ({
      results: list.map((word) => ({
        word,
        drawable: word === "cat",
        source: word === "cat" ? "quickdraw" : null,
      })),
    });
    await handler()({ type: "RESOLVE_WORDS", words: ["cat", "puppet", "Wales"] });
    resolved = async () => ({ error: "The AutoSketch server is busy; try again in a minute" });
    await handler()({ type: "RESOLVE_WORDS", words: ["run"] });
    expect(await words()).toEqual([
      ["Wales", false],
      ["puppet", false],
    ]);
  });

  it("an offered word that later comes up on your turn gets the turn flag", async () => {
    resolved = async (list) => ({
      results: list.map((word) => ({ word, drawable: false, source: null })),
    });
    drawing = async (word) => ({ matched: false, word, reason: "no-category" });
    await handler()({ type: "RESOLVE_WORDS", words: ["puppet"] });
    await handler()({ type: "GET_DRAWING", word: "puppet" });
    expect(await store.list()).toEqual([{ word: "puppet", count: 2, lastAt: 1_000, turn: true }]);
  });

  it("a failed write changes nothing in the reply and rejects nothing unhandled", async () => {
    drawing = async (word) => ({ matched: false, word, reason: "no-category" });
    local.failing = true;
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    expect(await handler()({ type: "GET_DRAWING", word: "puppet" })).toMatchObject({
      matched: false,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
