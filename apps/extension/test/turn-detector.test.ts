// T3.4: the turn detector on the fake skribbl.io page (docs/specs/02-skribbl-integration.md §2).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SELECTORS, TOOLBAR_HIDDEN_CLASS, type SelectorName } from "../src/skribbl/selectors";
import {
  createTurnDetector,
  readDrawerWord,
  TURN_DEBOUNCE_MS,
  type Turn,
  type TurnDetector,
} from "../src/skribbl/turn-detector";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

/** Counts MutationObservers that are observing, so tests can check none run while OFF. */
class CountingObserver extends MutationObserver {
  static created = 0;
  static active = new Set<CountingObserver>();
  constructor(callback: MutationCallback) {
    super(callback);
    CountingObserver.created += 1;
  }
  override observe(target: Node, options?: MutationObserverInit): void {
    CountingObserver.active.add(this);
    super.observe(target, options);
  }
  override disconnect(): void {
    CountingObserver.active.delete(this);
    super.disconnect();
  }
}

type Entry = ["started" | "ended", Turn];

let game: FakeGame;
let detector: TurnDetector;
let log: Entry[];
let clock: number;

beforeEach(() => {
  vi.useFakeTimers();
  CountingObserver.created = 0;
  CountingObserver.active.clear();
  vi.stubGlobal("MutationObserver", CountingObserver);
  clock = 1_000;
  log = [];
  game = createFakeGame();
  detector = createTurnDetector({
    onTurnStarted: (turn) => log.push(["started", turn]),
    onTurnEnded: (turn) => log.push(["ended", turn]),
    now: () => clock,
  });
});

afterEach(() => {
  detector.stop();
  game.dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const $ = (name: SelectorName) => document.querySelector<HTMLElement>(SELECTORS[name])!;
/** Lets MutationObserver callbacks run (microtasks), without moving the fake clock. */
const flush = () => vi.advanceTimersByTimeAsync(0);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const kinds = () => log.map(([kind, turn]) => `${kind} ${turn.word}`);

describe("readDrawerWord", () => {
  it("returns the trimmed word only while all three conditions hold", () => {
    expect(readDrawerWord()).toBeNull();
    game.startMyTurn("  ice-cream cone \n", 80);
    expect(readDrawerWord()).toBe("ice-cream cone");
    game.endTurn();
    expect(readDrawerWord()).toBeNull(); // the text is still there, but hidden
  });

  it("returns null on a page without the game", () => {
    game.dispose();
    expect(readDrawerWord()).toBeNull();
    game = createFakeGame();
  });
});

describe("turn start and end", () => {
  it("reports a turn once, 50 ms after it starts", async () => {
    detector.start();
    await wait(100);
    clock = 2_000;
    game.startMyTurn("hot dog", 80);
    await wait(TURN_DEBOUNCE_MS - 1);
    expect(log).toEqual([]);
    await wait(1);
    expect(log).toEqual([["started", { word: "hot dog", startedAt: 2_000, lateStart: false }]]);
    expect(detector.currentTurn()).toEqual({ word: "hot dog", startedAt: 2_000, lateStart: false });
    await wait(30_000); // the clock ticking down isn't a new turn
    expect(log).toHaveLength(1);
  });

  it("reports the end at once when toolbar-hidden comes back, with the same turn", async () => {
    detector.start();
    game.startMyTurn("cat", 80);
    await wait(TURN_DEBOUNCE_MS);
    game.endTurn();
    await flush();
    expect(kinds()).toEqual(["started cat", "ended cat"]);
    expect(log[1]?.[1]).toBe(log[0]?.[1]);
    expect(detector.currentTurn()).toBeNull();
    await wait(1_000);
    expect(log).toHaveLength(2);
  });

  it("ends the turn when its time runs out", async () => {
    detector.start();
    game.startMyTurn("cat", 3);
    await wait(2_999);
    expect(kinds()).toEqual(["started cat"]);
    await wait(1);
    expect(kinds()).toEqual(["started cat", "ended cat"]);
  });

  it("reports each turn exactly once, and the same word twice as two turns", async () => {
    detector.start();
    for (const word of ["cat", "cat", "giraffe"]) {
      clock += 90_000;
      game.startMyTurn(word, 80);
      await wait(5_000);
      game.endTurn();
      await wait(20_000); // other players' turns
    }
    expect(kinds()).toEqual([
      "started cat",
      "ended cat",
      "started cat",
      "ended cat",
      "started giraffe",
      "ended giraffe",
    ]);
    const starts = log.filter(([kind]) => kind === "started").map(([, turn]) => turn.startedAt);
    expect(new Set(starts).size).toBe(3);
  });

  it("gives one start when the game makes its changes in separate steps within 50 ms", async () => {
    detector.start();
    $("wordText").textContent = "duck";
    $("wordText").style.display = "";
    await wait(20);
    $("wrapper").classList.remove(TOOLBAR_HIDDEN_CLASS);
    await wait(20);
    $("wordDescription").textContent = "DRAW THIS";
    await wait(TURN_DEBOUNCE_MS - 1);
    expect(log).toEqual([]);
    await wait(1);
    expect(kinds()).toEqual(["started duck"]);
  });
});

describe("not your turn", () => {
  it("between turns, nothing is reported", async () => {
    detector.start();
    await wait(1_000);
    $("wordDescription").textContent = "Someone else is drawing";
    await wait(1_000);
    expect(log).toEqual([]);
  });

  it("each condition alone is not enough", async () => {
    detector.start();
    // Word shown, but toolbar-hidden still there.
    $("wordText").textContent = "cat";
    $("wordText").style.display = "";
    await wait(100);
    // toolbar-hidden gone, word hidden.
    $("wordText").style.display = "none";
    $("wrapper").classList.remove(TOOLBAR_HIDDEN_CLASS);
    await wait(100);
    // Word shown but blank.
    $("wordText").textContent = "   ";
    $("wordText").style.display = "";
    await wait(100);
    // Everything else holds, but not in a room.
    $("gameRoot").style.display = "none";
    $("wordText").textContent = "cat";
    await wait(100);
    expect(log).toEqual([]);
  });

  it("the word left in place after a turn doesn't start another", async () => {
    detector.start();
    game.startMyTurn("cat", 80);
    await wait(100);
    game.endTurn();
    await wait(100);
    $("wordDescription").textContent = "WAITING FOR PLAYERS";
    await wait(1_000);
    expect(kinds()).toEqual(["started cat", "ended cat"]);
  });

  it("a flicker shorter than 50 ms is not a turn", async () => {
    detector.start();
    game.startMyTurn("cat", 80);
    await wait(20);
    game.endTurn();
    await wait(1_000);
    expect(log).toEqual([]);
  });
});

describe("other ways a turn ends", () => {
  it("the word hidden without toolbar-hidden ends the turn after the debounce", async () => {
    detector.start();
    game.startMyTurn("cat", 80);
    await wait(100);
    $("wordText").style.display = "none";
    await wait(TURN_DEBOUNCE_MS - 1);
    expect(kinds()).toEqual(["started cat"]);
    await wait(1);
    expect(kinds()).toEqual(["started cat", "ended cat"]);
  });

  it("a different word while drawing ends the turn and starts a new one", async () => {
    detector.start();
    game.startMyTurn("cat", 80);
    await wait(100);
    // Edit the text node in place: a characterData mutation, not childList.
    ($("wordText").firstChild as Text).data = "dog";
    await wait(TURN_DEBOUNCE_MS);
    expect(kinds()).toEqual(["started cat", "ended cat", "started dog"]);
    expect(log[2]?.[1].lateStart).toBe(false);
  });
});

describe("switched on mid-turn", () => {
  it("reports the turn under way with lateStart, later turns without", async () => {
    game.startMyTurn("cat", 80);
    await wait(10_000);
    detector.start();
    await wait(TURN_DEBOUNCE_MS);
    expect(log).toEqual([["started", { word: "cat", startedAt: 1_000, lateStart: true }]]);
    game.endTurn();
    await wait(100);
    game.startMyTurn("dog", 80);
    await wait(100);
    expect(kinds()).toEqual(["started cat", "ended cat", "started dog"]);
    expect(log[2]?.[1].lateStart).toBe(false);
  });

  it("a turn that ends before the first check doesn't make the next one late", async () => {
    game.startMyTurn("cat", 80);
    detector.start();
    await wait(10);
    game.endTurn();
    await wait(10);
    game.startMyTurn("dog", 80);
    await wait(TURN_DEBOUNCE_MS);
    expect(log).toEqual([["started", { word: "dog", startedAt: 1_000, lateStart: false }]]);
  });
});

describe("switch OFF: no observers, no events", () => {
  it("does nothing before start()", async () => {
    game.startMyTurn("cat", 80);
    await wait(1_000);
    game.endTurn();
    await wait(1_000);
    expect(log).toEqual([]);
    expect(CountingObserver.created).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(detector.isRunning()).toBe(false);
  });

  it("stop() mid-turn disconnects, forgets the turn without an end event, and stays quiet", async () => {
    detector.start();
    game.startMyTurn("cat", 80);
    await wait(100);
    expect(CountingObserver.active.size).toBe(1);
    detector.stop();
    expect(CountingObserver.active.size).toBe(0);
    expect(detector.currentTurn()).toBeNull();
    game.endTurn();
    game.startMyTurn("dog", 80);
    await wait(1_000);
    game.endTurn();
    await wait(100);
    expect(kinds()).toEqual(["started cat"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stop() during the debounce cancels the pending start", async () => {
    detector.start();
    game.startMyTurn("cat", 80);
    await wait(20);
    detector.stop();
    await wait(1_000);
    expect(log).toEqual([]);
  });

  it("start() twice uses one observer; start() after stop() works again", async () => {
    detector.start();
    detector.start();
    expect(CountingObserver.created).toBe(1);
    game.startMyTurn("cat", 80);
    await wait(100);
    detector.stop();
    game.endTurn();
    await wait(100);
    detector.start();
    game.startMyTurn("dog", 80);
    await wait(100);
    expect(kinds()).toEqual(["started cat", "started dog"]);
    expect(CountingObserver.active.size).toBe(1);
  });
});

describe("game elements missing at start", () => {
  it("waits for them, then observes them and stops watching the document", async () => {
    const root = $("gameRoot");
    root.remove();
    detector.start();
    await wait(100);
    expect(CountingObserver.active.size).toBe(1); // the document watcher
    document.body.append(root);
    await flush();
    game.startMyTurn("cat", 80);
    await wait(TURN_DEBOUNCE_MS);
    expect(kinds()).toEqual(["started cat"]);
    expect(CountingObserver.created).toBe(2);
    expect(CountingObserver.active.size).toBe(1); // only the game observer now
  });
});

describe("onError (T6.1)", () => {
  it("gets what the observer and timer callbacks throw, and the detector keeps going", async () => {
    detector.stop();
    const errors: unknown[] = [];
    let throwOnStart = true;
    detector = createTurnDetector({
      onTurnStarted(turn) {
        log.push(["started", turn]);
        if (throwOnStart) throw new Error("start failed");
      },
      onTurnEnded(turn) {
        log.push(["ended", turn]);
        throw new Error("end failed");
      },
      now: () => clock,
      onError: (error) => errors.push(error),
    });
    detector.start();
    game.startMyTurn("cat", 80);
    await wait(TURN_DEBOUNCE_MS); // the timer's check
    game.endTurn();
    await flush(); // the observer
    throwOnStart = false;
    game.startMyTurn("dog", 80);
    await wait(TURN_DEBOUNCE_MS);
    expect(kinds()).toEqual(["started cat", "ended cat", "started dog"]);
    expect(errors.map((e) => (e as Error).message)).toEqual(["start failed", "end failed"]);
  });

  it("guards the observer that waits for the game's elements too", async () => {
    detector.stop();
    const wordContainer = $("wordContainer");
    const parent = wordContainer.parentElement!;
    wordContainer.remove();
    const errors: unknown[] = [];
    detector = createTurnDetector({
      onTurnStarted() {
        throw new Error("start failed");
      },
      onTurnEnded() {},
      now: () => clock,
      onError: (error) => errors.push(error),
    });
    detector.start();
    vi.spyOn(document, "querySelector").mockImplementationOnce(() => {
      throw new Error("query failed");
    });
    parent.append(wordContainer); // the waiter's callback runs and attaches
    await flush();
    expect(errors.map((e) => (e as Error).message)).toEqual(["query failed"]);
    vi.restoreAllMocks();
  });

  it("without onError, a callback's error is thrown as before", async () => {
    detector.stop();
    detector = createTurnDetector({
      onTurnStarted() {
        throw new Error("start failed");
      },
      onTurnEnded() {},
      now: () => clock,
    });
    detector.start();
    game.startMyTurn("cat", 80);
    await expect(wait(TURN_DEBOUNCE_MS)).rejects.toThrow("start failed");
  });
});
