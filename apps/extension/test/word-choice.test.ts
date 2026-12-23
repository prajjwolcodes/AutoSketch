// T8.5: the word-choice highlight (docs/specs/07-word-choice.md §3–4) on the fake page's choose
// phase, with fake timers and a fake RESOLVE_WORDS.
import type { ResolveReply } from "@autosketch/shared";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { SELECTORS } from "../src/skribbl/selectors";
import {
  createWordChoiceWatcher,
  MARK_ATTRIBUTE,
  MARK_CSS,
  readWordChoice,
  STYLE_ID,
  WORD_CHOICE_DEBOUNCE_MS,
  type WordChoiceWatcher,
} from "../src/skribbl/word-choice";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

/** Drawable: "cat" and "dog" from Quick, Draw!, "lock" from icons. */
function drawable(words: string[]): ResolveReply {
  const sources: Record<string, "quickdraw" | "icons"> = {
    cat: "quickdraw",
    dog: "quickdraw",
    lock: "icons",
  };
  return {
    results: words.map((word) => {
      const source = sources[word] ?? null;
      return { word, drawable: source !== null, source };
    }),
  };
}

let game: FakeGame;
let resolveWords: Mock<(words: string[]) => Promise<ResolveReply>>;
let errors: unknown[];
let watcher: WordChoiceWatcher;

beforeEach(() => {
  vi.useFakeTimers();
  game = createFakeGame({ now: Date.now });
  errors = [];
  resolveWords = vi.fn(async (words: string[]) => drawable(words));
  watcher = createWordChoiceWatcher({
    resolveWords: (words) => resolveWords(words),
    now: Date.now,
    onError: (error) => errors.push(error),
  });
});

afterEach(() => {
  watcher.stop();
  game.dispose();
  vi.useRealTimers();
});

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const settle = () => wait(WORD_CHOICE_DEBOUNCE_MS);
const words = () => Array.from(document.querySelectorAll<HTMLElement>(SELECTORS.wordChoice));
/** Each offered word with its mark, or null. */
const marks = () => words().map((w) => [w.textContent, w.getAttribute(MARK_ATTRIBUTE)]);
const style = () => document.getElementById(STYLE_ID);
const noMarks = () => {
  expect(document.querySelectorAll(`[${MARK_ATTRIBUTE}]`)).toHaveLength(0);
  expect(style()).toBeNull();
};

describe("readWordChoice (spec 07 §3)", () => {
  it("is the offered words while all four conditions hold", () => {
    expect(readWordChoice()).toBeNull();
    game.offerWords(["cat", "run"]);
    expect(readWordChoice()).toEqual(words());
    game.pickWord(0);
    expect(readWordChoice()).toEqual(words()); // nothing changes until the turn starts
    game.startMyTurn("cat", 80);
    expect(readWordChoice()).toBeNull(); // the wrapper lost toolbar-hidden
  });

  it("is 'combination' when some word is hidden, and null for guessers or outside a room", () => {
    game.offerWords(["eye"], { combination: ["bat"] });
    expect(readWordChoice()).toBe("combination");
    game.pickWord(0);
    expect(readWordChoice()).toBe("combination");
    game.othersChoosing("Bob");
    expect(readWordChoice()).toBeNull();
    game.offerWords(["cat"]);
    game.leaveRoom();
    expect(readWordChoice()).toBeNull();
  });
});

describe("createWordChoiceWatcher", () => {
  it("not started: no observer, timer or message, whatever the page does", async () => {
    game.offerWords(["cat", "dog"]);
    await wait(1_000);
    expect(resolveWords).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    noMarks();
  });

  it("asks once per choice, with the distinct words, after the debounce", async () => {
    watcher.start();
    game.offerWords(["cat", "puppet", "cat"]);
    await wait(WORD_CHOICE_DEBOUNCE_MS - 1);
    expect(resolveWords).not.toHaveBeenCalled();
    await wait(1);
    expect(resolveWords.mock.calls).toEqual([[["cat", "puppet"]]]);
    // Seen when the debounced check ran, which was just now.
    expect(watcher.currentChoice()).toEqual({
      words: ["cat", "puppet", "cat"],
      seenAt: Date.now(),
    });
    await wait(1_000);
    expect(resolveWords).toHaveBeenCalledTimes(1);
  });

  it("marks only the drawable words, with their source, and adds the stylesheet once", async () => {
    watcher.start();
    game.offerWords(["cat", "puppet", "lock"]);
    await settle();
    expect(marks()).toEqual([
      ["cat", "quickdraw"],
      ["puppet", null],
      ["lock", "icons"],
    ]);
    expect(document.querySelectorAll(`#${STYLE_ID}`)).toHaveLength(1);
    expect(style()?.parentElement).toBe(document.head);
    expect(style()?.textContent).toBe(MARK_CSS);
    expect(MARK_CSS).toContain(`${SELECTORS.wordChoice}[${MARK_ATTRIBUTE}]`);
  });

  it("adds no stylesheet when nothing is drawable", async () => {
    watcher.start();
    game.offerWords(["puppet", "run"]);
    await settle();
    expect(resolveWords).toHaveBeenCalledTimes(1);
    noMarks();
  });

  it("takes the marks and the stylesheet away at once when the turn starts after the pick", async () => {
    watcher.start();
    game.offerWords(["cat", "dog"]);
    await settle();
    game.pickWord(0);
    await Promise.resolve();
    expect(marks()).toEqual([
      ["cat", "quickdraw"],
      ["dog", "quickdraw"],
    ]); // the pick alone changes nothing on the page (spec 07 §2)
    game.startMyTurn("cat", 80);
    await Promise.resolve(); // the observer's callback, before any debounce
    noMarks();
    expect(watcher.currentChoice()).toBeNull();
  });

  it("and at the next overlay state, and on stop()", async () => {
    watcher.start();
    game.offerWords(["cat"]);
    await settle();
    game.othersChoosing("Bob");
    await Promise.resolve();
    noMarks();

    game.offerWords(["dog"]);
    await settle();
    expect(marks()).toEqual([["dog", "quickdraw"]]);
    watcher.stop();
    noMarks();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the same words offered again later are a new choice, asked about again", async () => {
    watcher.start();
    game.offerWords(["cat"]);
    await settle();
    game.pickWord(0);
    game.startMyTurn("cat", 80);
    game.endTurn();
    game.offerWords(["cat"]);
    await settle();
    expect(resolveWords).toHaveBeenCalledTimes(2);
    expect(marks()).toEqual([["cat", "quickdraw"]]);
  });

  it("Combination mode: nothing sent or marked, before or after the first pick", async () => {
    watcher.start();
    game.offerWords(["cat", "dog"], { combination: ["lock", "puppet"] });
    await settle();
    game.pickWord(0);
    await settle();
    game.pickSecond(0);
    await settle();
    expect(resolveWords).not.toHaveBeenCalled();
    noMarks();
  });

  it("guessers: nothing sent", async () => {
    watcher.start();
    game.othersChoosing("Bob");
    await settle();
    expect(resolveWords).not.toHaveBeenCalled();
  });

  it("an answer for a choice that has ended changes nothing", async () => {
    let answer: (reply: ResolveReply) => void = () => {};
    resolveWords.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    watcher.start();
    game.offerWords(["cat"]);
    await settle();
    game.pickWord(0);
    game.startMyTurn("cat", 80);
    await Promise.resolve();
    answer(drawable(["cat"]));
    await settle();
    noMarks();
    expect(errors).toEqual([]);
  });

  it("an answer that comes after stop() changes nothing", async () => {
    let answer: (reply: ResolveReply) => void = () => {};
    resolveWords.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    watcher.start();
    game.offerWords(["cat"]);
    await settle();
    watcher.stop();
    answer(drawable(["cat"]));
    await settle();
    noMarks();
  });

  it("an error reply or a rejection marks nothing, and isn't an error", async () => {
    resolveWords.mockResolvedValueOnce({ error: "Couldn't reach the AutoSketch server" });
    watcher.start();
    game.offerWords(["cat"]);
    await settle();
    noMarks();
    resolveWords.mockRejectedValueOnce(new Error("no background"));
    game.othersChoosing("Bob");
    game.offerWords(["dog"]);
    await settle();
    noMarks();
    expect(errors).toEqual([]);
    expect(resolveWords).toHaveBeenCalledTimes(2);
  });

  it("never changes the words' text, classes or styles, and dispatches nothing on them", async () => {
    watcher.start();
    game.offerWords(["cat", "lock", "puppet"]);
    const before = words().map((w) => [w.textContent, w.className, w.getAttribute("style")]);
    await settle();
    expect(words().map((w) => [w.textContent, w.className, w.getAttribute("style")])).toEqual(
      before,
    );
    expect(words().map((w) => w.getAttributeNames())).toEqual([
      ["class", MARK_ATTRIBUTE],
      ["class", MARK_ATTRIBUTE],
      ["class"],
    ]);
    expect(game.getEvents()).toEqual([]);
    expect(game.getPicks()).toEqual([]);
  });

  it("finds a choice already showing when started (switched ON mid-choice)", async () => {
    game.offerWords(["cat"]);
    watcher.start();
    await settle();
    expect(marks()).toEqual([["cat", "quickdraw"]]);
  });

  it("waits for the word box if it isn't in the page yet", async () => {
    const box = document.querySelector(SELECTORS.wordChoices)!;
    const parent = box.parentElement!;
    box.remove();
    watcher.start();
    await wait(1_000);
    parent.append(box);
    game.offerWords(["dog"]);
    await settle();
    expect(marks()).toEqual([["dog", "quickdraw"]]);
  });

  it("an error thrown while asking goes to onError, and the page is left alone", async () => {
    resolveWords.mockImplementationOnce(() => {
      throw new Error("bad");
    });
    watcher.start();
    game.offerWords(["cat"]);
    await settle();
    expect(errors).toEqual([new Error("bad")]);
    noMarks();
  });
});
