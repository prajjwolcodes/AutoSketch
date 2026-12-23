// T4.6: the content script's state machine (docs/specs/01-architecture.md) on the fake page, with
// fake timers, a fake background (getDrawing, reportStatus, the shortcut) and in-memory settings.
import {
  DEFAULT_SETTINGS,
  fitSideBySide,
  fitStrokes,
  planSchedule,
  type TurnDrawing,
  type GetDrawingReply,
  type ResolveReply,
  type Settings,
  type Status,
  type Stroke,
} from "@autosketch/shared";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import {
  ANOTHER_MIN_GAP_MS,
  createController,
  type Controller,
  type ControllerOptions,
} from "../src/content/controller";
import { ANOTHER_BUTTON_ID } from "../src/skribbl/another-button";
import { installPointerCaptureShim, SYNTHETIC_POINTER_ID } from "../src/skribbl/pointer-shim";
import { SELECTORS } from "../src/skribbl/selectors";
import { SKRIBBL_CHANGED_STATUS, SELF_CHECK_GRACE_MS } from "../src/skribbl/self-check";
import { TURN_DEBOUNCE_MS } from "../src/skribbl/turn-detector";
import { MARK_ATTRIBUTE, STYLE_ID, WORD_CHOICE_DEBOUNCE_MS } from "../src/skribbl/word-choice";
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

/** A 24-point circle, a line and a dot (Quick, Draw! coordinates, 0–255). */
const STROKES: Stroke[] = [
  [
    Array.from({ length: 24 }, (_, i) => Math.round(128 + 100 * Math.cos((2 * Math.PI * i) / 23))),
    Array.from({ length: 24 }, (_, i) => Math.round(128 + 100 * Math.sin((2 * Math.PI * i) / 23))),
  ],
  [
    [60, 200],
    [200, 200],
  ],
  [[128], [100]],
];

function matched(word: string): TurnDrawing {
  return {
    matched: true,
    word,
    category: word,
    via: "exact",
    source: "quickdraw",
    drawing: { id: "1", strokes: STROKES, width: 256, height: 256 },
    attribution: "Quick, Draw! by Google, CC BY 4.0",
    choices: 30,
  };
}

const DELAY_MS = 1_000;
const ON: Settings = { ...DEFAULT_SETTINGS, enabled: true, startDelayMs: [DELAY_MS, DELAY_MS] };

let game: FakeGame;
let statuses: Status[];
/** Runs after each report is recorded: a test can make reporting throw (T6.1). */
let afterReport: ((status: Status) => void) | null;
let stored: Settings;
let listeners: Set<(settings: Settings) => void>;
/** Called when the "draw-another" shortcut is pressed in the tab. */
let shortcutListeners: Set<() => void>;
let getDrawing: Mock<ControllerOptions["getDrawing"]>;
let resolveWords: Mock<(words: string[]) => Promise<ResolveReply>>;
let controller: Controller;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MutationObserver", CountingObserver);
  CountingObserver.created = 0;
  CountingObserver.active.clear();
  game = createFakeGame({ now: Date.now });
  installPointerCaptureShim(); // after the fake, which replaces the capture methods
  statuses = [];
  afterReport = null;
  stored = { ...DEFAULT_SETTINGS };
  listeners = new Set();
  shortcutListeners = new Set();
  getDrawing = vi.fn<ControllerOptions["getDrawing"]>(async (word) => matched(word));
  resolveWords = vi.fn(() => Promise.resolve<ResolveReply>({ error: "not in these tests" }));
  controller = createController({
    getDrawing: (...args) => getDrawing(...args),
    resolveWords: (words) => resolveWords(words),
    reportStatus(status) {
      statuses.push(status);
      afterReport?.(status);
    },
    readSettings: () => Promise.resolve({ ...stored }),
    watchSettings(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onDrawAnother(listener) {
      shortcutListeners.add(listener);
      return () => shortcutListeners.delete(listener);
    },
    now: Date.now,
    random: () => 0.5,
  });
});

afterEach(() => {
  controller.stop();
  game.dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Store new settings and tell the watchers, as chrome.storage.onChanged would. */
function change(patch: Partial<Settings>): void {
  stored = { ...stored, ...patch };
  for (const listener of listeners) listener({ ...stored });
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const kinds = () => statuses.map((s) => s.kind);
const pageEvents = () => game.getEvents().filter((e) => !e.isTrusted);
const canvasEvents = () => pageEvents().filter((e) => e.target === "canvas");
const clockText = () => document.querySelector<HTMLElement>("#game-clock .text")!;

/** Switch on, start a turn and let the detector see it (50 ms debounce). */
async function startTurn(word = "cat", seconds = 80): Promise<void> {
  game.startMyTurn(word, seconds);
  await wait(TURN_DEBOUNCE_MS);
}

/** Waits until the last status is `kind`, up to `limitMs`. */
async function waitFor(kind: Status["kind"], limitMs = 20_000): Promise<void> {
  for (let waited = 0; statuses.at(-1)?.kind !== kind; waited += 10) {
    if (waited > limitMs) throw new Error(`no "${kind}" status: ${kinds().join(", ")}`);
    await wait(10);
  }
}

function stubCanvasPixels(fill: number | "no-context" | "throws"): void {
  const { width, height } = game.canvas;
  const context =
    fill === "no-context"
      ? null
      : {
          getImageData() {
            if (fill === "throws") throw new DOMException("tainted", "SecurityError");
            return { data: new Uint8ClampedArray(width * height * 4).fill(fill) };
          },
        };
  Object.defineProperty(game.canvas, "getContext", { value: () => context, configurable: true });
}

describe("switched OFF", () => {
  it("does nothing on the page: no observers, timers, events, messages or fetches", async () => {
    await controller.start();
    await startTurn();
    await wait(10_000);
    game.endTurn();
    await startTurn("dog");
    await wait(10_000);

    expect(CountingObserver.created).toBe(0);
    expect(shortcutListeners.size).toBe(0);
    expect(document.getElementById(ANOTHER_BUTTON_ID)).toBeNull();
    expect(statuses).toEqual([]);
    expect(getDrawing).not.toHaveBeenCalled();
    expect(resolveWords).not.toHaveBeenCalled();
    expect(pageEvents()).toEqual([]);
    expect(game.getSegments()).toEqual([]);
    game.endTurn();
    expect(vi.getTimerCount()).toBe(0); // the fake's clock stopped; nothing of ours is pending
  });

  it("switching OFF stops observing and checking", async () => {
    stored = { ...ON };
    await controller.start();
    expect(CountingObserver.active.size).toBeGreaterThan(0);
    change({ enabled: false });
    expect(statuses).toEqual([{ kind: "idle" }, { kind: "off" }]);
    expect(CountingObserver.active.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the word-choice highlight (spec 07 §3)", () => {
  const marked = () =>
    Array.from(document.querySelectorAll(`[${MARK_ATTRIBUTE}]`)).map((e) => e.textContent);
  const drawableCat = (words: string[]): ResolveReply => ({
    results: words.map((word) => ({
      word,
      drawable: word === "cat",
      source: word === "cat" ? "quickdraw" : null,
    })),
  });

  it("OFF: offered words are never sent or marked, and nothing observes the page", async () => {
    await controller.start();
    game.offerWords(["cat", "dog"]);
    await wait(1_000);
    expect(resolveWords).not.toHaveBeenCalled();
    expect(CountingObserver.created).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(marked()).toEqual([]);
  });

  it("ON: marks the drawable words without changing the status, then draws the picked one", async () => {
    resolveWords.mockImplementation(async (words) => drawableCat(words));
    stored = { ...ON };
    await controller.start();
    game.offerWords(["cat", "puppet"]);
    await wait(WORD_CHOICE_DEBOUNCE_MS);
    expect(resolveWords.mock.calls).toEqual([[["cat", "puppet"]]]);
    expect(marked()).toEqual(["cat"]);
    expect(statuses).toEqual([{ kind: "idle" }]);

    game.pickWord(0);
    await startTurn("cat");
    expect(marked()).toEqual([]);
    expect(document.getElementById(STYLE_ID)).toBeNull();
    await waitFor("done");
    expect(getDrawing.mock.calls).toEqual([["cat"]]);
  });

  it("switching OFF or stopping during a choice takes the marks away at once", async () => {
    resolveWords.mockImplementation(async (words) => drawableCat(words));
    stored = { ...ON };
    await controller.start();
    game.offerWords(["cat"]);
    await wait(WORD_CHOICE_DEBOUNCE_MS);
    expect(marked()).toEqual(["cat"]);
    change({ enabled: false });
    expect(marked()).toEqual([]);
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(CountingObserver.active.size).toBe(0);

    change({ enabled: true });
    await wait(WORD_CHOICE_DEBOUNCE_MS); // the choice still showing is found again
    expect(marked()).toEqual(["cat"]);
    controller.stop();
    expect(marked()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an error thrown by the highlight's callbacks shows as an error status (T6.1)", async () => {
    resolveWords.mockImplementation(() => {
      throw new Error("boom");
    });
    stored = { ...ON };
    await controller.start();
    game.offerWords(["cat"]);
    await wait(WORD_CHOICE_DEBOUNCE_MS);
    expect(statuses.at(-1)).toEqual({ kind: "error", message: "AutoSketch hit an error: boom" });
  });
});

describe("a turn", () => {
  it("fetches, waits the start delay, draws in black, reports progress, done, then idle", async () => {
    stored = { ...ON };
    await controller.start();
    expect(statuses).toEqual([{ kind: "idle" }]);

    await startTurn("cat");
    expect(getDrawing.mock.calls).toEqual([["cat"]]);
    expect(statuses.slice(1, 3)).toEqual([
      { kind: "fetching", word: "cat" },
      { kind: "drawing", word: "cat", progress: 0 },
    ]);
    await wait(DELAY_MS - 1);
    expect(pageEvents()).toEqual([]); // nothing before the start delay is over
    await wait(1);
    expect(pageEvents().length).toBeGreaterThan(0);

    await waitFor("done");
    const progress = statuses.filter((s) => s.kind === "drawing").map((s) => s.progress);
    expect(progress).toHaveLength(1 + STROKES.length);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(1);
    expect(statuses.at(-1)).toEqual({ kind: "done", word: "cat" });

    const segments = game.getSegments();
    expect(new Set(segments.map((s) => s.stroke))).toEqual(new Set([0, 1, 2]));
    // "auto" on the 800 px canvas is 10 (spec 03 §4).
    expect(new Set(segments.map((s) => `${s.color} ${s.size}`))).toEqual(
      new Set(["rgb(0, 0, 0) 10"]),
    );
    expect(canvasEvents().every((e) => e.pointerId === SYNTHETIC_POINTER_ID)).toBe(true);
    expect(game.activePointer()).toBeNull();
    expect(game.getErrors()).toEqual([]);

    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });
  });

  it("draws the same word again on the next turn", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await waitFor("done");
    const firstTurn = game.getSegments().length;
    game.endTurn();
    await wait(0); // the game shows the results between turns; the detector sees the end
    await startTurn("cat");
    await waitFor("done");

    expect(getDrawing).toHaveBeenCalledTimes(2);
    expect(game.getSegments().length).toBe(2 * firstTurn);
    expect(kinds().filter((k) => k === "done")).toHaveLength(2);
  });

  it("uses the brush and speed set when the delay ends", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    change({ brush: 32, speed: "natural" });
    await waitFor("done");

    expect(new Set(game.getSegments().map((s) => s.size))).toEqual(new Set([32]));
    // Natural pauses are 120–300 ms; fast ones are 30 ms.
    const downs = canvasEvents().filter((e) => e.type === "pointerdown");
    const ups = canvasEvents().filter((e) => e.type === "pointerup");
    expect(downs[1]!.time - ups[0]!.time).toBeGreaterThanOrEqual(120);
  });

  it("waits a delay drawn from startDelayMs", async () => {
    stored = { ...ON, startDelayMs: [2_000, 4_000] }; // random() = 0.5 → 3 s
    await controller.start();
    await startTurn("cat");
    await wait(2_999);
    expect(pageEvents()).toEqual([]);
    await wait(1);
    expect(pageEvents().length).toBeGreaterThan(0);
  });
});

describe("stopping mid-turn", () => {
  it("turn ends while drawing: stops at once, releases the pointer, aborted turn-ended", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 100); // into the circle
    expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);

    game.endTurn();
    await wait(0);
    const sent = pageEvents().length;
    expect(game.activePointer()).toBeNull();
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "turn-ended" });

    await wait(10_000);
    expect(pageEvents()).toHaveLength(sent);
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "turn-ended" }); // until the next turn
    await startTurn("dog");
    expect(statuses.at(-1)).toEqual({ kind: "drawing", word: "dog", progress: 0 });
  });

  it("turn ends during the start delay: nothing is sent to the page", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS / 2);
    game.endTurn();
    await wait(10_000);

    expect(pageEvents()).toEqual([]);
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "turn-ended" });
  });

  it("turn ends while fetching: the late reply is ignored", async () => {
    stored = { ...ON };
    let answer!: (reply: GetDrawingReply) => void;
    getDrawing.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await controller.start();
    await startTurn("cat");
    expect(statuses.at(-1)).toEqual({ kind: "fetching", word: "cat" });
    game.endTurn();
    await wait(0);
    answer(matched("cat"));
    await wait(10_000);

    expect(statuses.slice(-1)).toEqual([{ kind: "aborted", reason: "turn-ended" }]);
    expect(pageEvents()).toEqual([]);
  });

  it("switched OFF while drawing: stops at once and reports off", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 100);
    expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);

    change({ enabled: false });
    await wait(0);
    const sent = pageEvents().length;
    expect(game.activePointer()).toBeNull();
    expect(statuses.at(-1)).toEqual({ kind: "off" });

    await wait(10_000);
    game.endTurn();
    await startTurn("dog");
    await wait(10_000);
    expect(pageEvents()).toHaveLength(sent);
    expect(statuses.at(-1)).toEqual({ kind: "off" });
    expect(getDrawing).toHaveBeenCalledTimes(1);
  });

  it("stop() (extension reloaded) stops drawing and reports nothing more", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 100);
    const reported = statuses.length;

    controller.stop();
    await wait(0);
    const sent = pageEvents().length;
    expect(game.activePointer()).toBeNull();
    change({ enabled: false });
    change({ enabled: true });
    await wait(10_000);
    expect(statuses).toHaveLength(reported);
    expect(pageEvents()).toHaveLength(sent);
    expect(listeners.size).toBe(0);
    expect(CountingObserver.active.size).toBe(0);
  });

  it("the turn ends between strokes before the detector notices: aborted turn-ended", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 100);
    // #game hidden (left the room) changes nothing the detector watches; the driver's
    // before-each-stroke check catches it.
    document.querySelector<HTMLElement>("#game")!.style.display = "none";
    await wait(5_000);

    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "turn-ended" });
    expect(new Set(game.getSegments().map((s) => s.stroke))).toEqual(new Set([0]));
    game.endTurn(); // the detector catches up: the status stays until the next turn
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "turn-ended" });
  });

  it("turn ends as the last pointerup goes out: aborted, never done afterwards", async () => {
    stored = { ...ON };
    let ups = 0;
    game.canvas.addEventListener("pointerup", () => {
      if (++ups === STROKES.length) game.endTurn(); // its mutation callback runs before the driver returns
    });
    await controller.start();
    await startTurn("cat");
    await wait(10_000);

    expect(ups).toBe(STROKES.length);
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "turn-ended" });
    expect(kinds()).not.toContain("done");
  });
});

describe("turns that aren't drawn", () => {
  it("no-match: nothing drawn until the turn ends, then idle", async () => {
    stored = { ...ON };
    getDrawing.mockResolvedValueOnce({ matched: false, word: "xylophone", reason: "no-category" });
    await controller.start();
    await startTurn("xylophone");
    await wait(10_000);

    expect(statuses.slice(1)).toEqual([
      { kind: "fetching", word: "xylophone" },
      { kind: "no-match", word: "xylophone" },
    ]);
    expect(pageEvents()).toEqual([]);
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });
  });

  it("an error reply is shown as the error status", async () => {
    stored = { ...ON };
    getDrawing.mockResolvedValueOnce({
      error: "The AutoSketch server is busy; try again in a minute",
    });
    await controller.start();
    await startTurn("cat");

    expect(statuses.at(-1)).toEqual({
      kind: "error",
      message: "The AutoSketch server is busy; try again in a minute",
    });
    expect(pageEvents()).toEqual([]);
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });
  });

  it("no background to answer: error status", async () => {
    stored = { ...ON };
    getDrawing.mockRejectedValueOnce(new Error("Receiving end does not exist."));
    await controller.start();
    await startTurn("cat");

    expect(statuses.at(-1)).toEqual({
      kind: "error",
      message: "AutoSketch couldn't get a drawing: Receiving end does not exist.",
    });
  });

  it.each([
    ["0", "no time on the clock"],
    ["?", "a clock that doesn't parse"],
  ])("no-time with %j: %s", async (text) => {
    stored = { ...ON, startDelayMs: [500, 500] };
    await controller.start();
    await startTurn("cat");
    clockText().textContent = text; // the fake's next tick is at 1,000 ms, after the plan at 550 ms
    await wait(500);

    expect(statuses.at(-1)).toEqual({ kind: "no-time", word: "cat" });
    expect(pageEvents()).toEqual([]);
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });
  });

  it("plans with the clock read after the delay", async () => {
    const fitted = fitStrokes({ strokes: STROKES }, game.canvas.width, game.canvas.height);
    const plan = (secondsLeft: number) =>
      planSchedule(fitted, { secondsLeft, speed: "fast", random: () => 0.5 });
    expect(plan(3).strokes).not.toEqual([]);
    expect(plan(1).strokes).toEqual([]);
    stored = { ...ON, startDelayMs: [2_000, 2_000] };
    await controller.start();
    await startTurn("cat", 3); // 3 s at the start, 1 s left after the delay
    await wait(2_000);

    expect(statuses.at(-1)).toEqual({ kind: "no-time", word: "cat" });
  });

  it("the toolbar is missing a control: skribbl.io changed, nothing drawn", async () => {
    stored = { ...ON };
    for (const size of document.querySelectorAll(".sizes .size")) size.remove();
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS);

    expect(statuses.at(-1)).toEqual(SKRIBBL_CHANGED_STATUS);
    expect(canvasEvents()).toEqual([]);
  });

  it("the canvas is gone when the delay ends: skribbl.io changed", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    game.canvas.remove();
    await wait(DELAY_MS);

    expect(statuses.at(-1)).toEqual(SKRIBBL_CHANGED_STATUS);
    expect(pageEvents()).toEqual([]);
  });
});

describe("Combination turns (spec 07 §6)", () => {
  const WORD = "eye+baseball bat";
  const noMatch = (word: string): GetDrawingReply => ({
    matched: false,
    word,
    reason: "no-category",
  });
  const unsupported = (): GetDrawingReply => ({ matched: false, reason: "unsupported-language" });
  const failed = (word: string): GetDrawingReply => ({ error: `no answer for ${word}` });
  /** Answers each part with `replies[i]`, by the part's position in the word. */
  function answer(...replies: ((word: string) => GetDrawingReply)[]): void {
    const parts = ["eye", "baseball bat"];
    getDrawing.mockImplementation((word) => {
      const reply = replies[parts.indexOf(word)];
      if (reply === undefined) throw new Error(`unexpected word ${word}`);
      return Promise.resolve(reply(word));
    });
  }

  it("draws both parts side by side: the first on the left, the second on the right", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn(WORD);
    expect(getDrawing.mock.calls).toEqual([["eye"], ["baseball bat"]]);
    expect(statuses.slice(1, 3)).toEqual([
      { kind: "fetching", word: WORD },
      { kind: "drawing", word: WORD, progress: 0 },
    ]);

    await waitFor("done");
    expect(statuses.at(-1)).toEqual({ kind: "done", word: WORD });
    const segments = game.getSegments();
    const xs = (stroke: number) =>
      segments.filter((s) => s.stroke === stroke).flatMap((s) => [s.from.x, s.to.x]);
    const half = game.canvas.width / 2;
    expect(new Set(segments.map((s) => s.stroke))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    for (const stroke of [0, 1, 2]) expect(Math.max(...xs(stroke))).toBeLessThan(half);
    for (const stroke of [3, 4, 5]) expect(Math.min(...xs(stroke))).toBeGreaterThanOrEqual(half);
    // Exactly where spec 03 §2a puts them: each stroke starts at its fitted first point.
    const fitted = fitSideBySide(
      { strokes: STROKES },
      { strokes: STROKES },
      game.canvas.width,
      game.canvas.height,
    );
    for (const stroke of [0, 3]) {
      expect(segments.find((s) => s.stroke === stroke)?.from).toEqual(fitted[stroke]![0]);
    }
    expect(game.activePointer()).toBeNull();
    expect(game.getErrors()).toEqual([]);
  });

  it("asks for both parts together, and draws only when both have answered", async () => {
    stored = { ...ON };
    const answers = new Map<string, (reply: GetDrawingReply) => void>();
    getDrawing.mockImplementation((word) => new Promise((resolve) => answers.set(word, resolve)));
    await controller.start();
    await startTurn(WORD);
    expect(getDrawing).toHaveBeenCalledTimes(2); // neither waits for the other's answer

    answers.get("baseball bat")!(matched("baseball bat"));
    await wait(DELAY_MS * 2);
    expect(statuses.at(-1)).toEqual({ kind: "fetching", word: WORD });
    expect(pageEvents()).toEqual([]);

    answers.get("eye")!(matched("eye"));
    await waitFor("done");
  });

  it.each([
    ["the second part has no drawing", [matched, noMatch]],
    ["the first part has no drawing and the second errs", [noMatch, failed]],
    ["the first part errs and the second has no drawing", [failed, noMatch]],
    ["the second part's language isn't supported", [matched, unsupported]],
  ])("no-match when %s: nothing drawn", async (_case, replies) => {
    stored = { ...ON };
    answer(...replies);
    await controller.start();
    await startTurn(WORD);
    await wait(10_000);

    expect(getDrawing).toHaveBeenCalledTimes(2);
    expect(statuses.slice(1)).toEqual([
      { kind: "fetching", word: WORD },
      { kind: "no-match", word: WORD },
    ]);
    expect(pageEvents()).toEqual([]);
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });
  });

  it("an error for a part: the error status, the first part's if both failed", async () => {
    stored = { ...ON };
    answer(matched, failed);
    await controller.start();
    await startTurn(WORD);
    expect(statuses.at(-1)).toEqual({ kind: "error", message: "no answer for baseball bat" });
    expect(pageEvents()).toEqual([]);

    game.endTurn();
    await wait(0);
    answer(failed, failed);
    await startTurn(WORD);
    expect(statuses.at(-1)).toEqual({ kind: "error", message: "no answer for eye" });
  });

  it("no background to answer one part: error status", async () => {
    stored = { ...ON };
    getDrawing.mockImplementation((word) =>
      word === "eye"
        ? Promise.resolve(matched(word))
        : Promise.reject(new Error("Receiving end does not exist.")),
    );
    await controller.start();
    await startTurn(WORD);
    expect(statuses.at(-1)).toEqual({
      kind: "error",
      message: "AutoSketch couldn't get a drawing: Receiving end does not exist.",
    });
  });

  it.each(["C++", "a+b+c", "+bat", "eye+"])(
    "a malformed word %j: no-match, no request",
    async (word) => {
      stored = { ...ON };
      await controller.start();
      await startTurn(word);
      await wait(10_000);

      expect(getDrawing).not.toHaveBeenCalled();
      expect(statuses.slice(1)).toEqual([
        { kind: "fetching", word },
        { kind: "no-match", word },
      ]);
      expect(pageEvents()).toEqual([]);
    },
  );

  it("the turn ends while the parts are fetched: the late replies are ignored", async () => {
    stored = { ...ON };
    const answers: ((reply: GetDrawingReply) => void)[] = [];
    getDrawing.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    await controller.start();
    await startTurn(WORD);
    game.endTurn();
    await wait(0);
    answers[0]!(matched("eye"));
    answers[1]!(matched("baseball bat"));
    await wait(10_000);

    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "turn-ended" });
    expect(pageEvents()).toEqual([]);
  });
});

describe("Draw another (spec 01, T9.2)", () => {
  /** A different picture than STROKES: a cross. */
  const CROSS: Stroke[] = [
    [
      [0, 255],
      [0, 255],
    ],
    [
      [255, 0],
      [0, 255],
    ],
  ];
  const cross = (word: string): TurnDrawing => ({
    ...matched(word),
    drawing: { ...matched(word).drawing, id: "2", strokes: CROSS },
  });
  const button = () =>
    document.getElementById(ANOTHER_BUTTON_ID)?.shadowRoot?.querySelector("button") ?? null;
  const label = () => button()?.textContent ?? null;
  const READY = "Draw another";
  const NO_TIME = "Not enough time";
  const ASKED_AGAIN = ["cat", { another: true }];

  /** The user's click on the button. */
  function press(): void {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, composed: true });
    Object.defineProperty(event, "isTrusted", { value: true });
    button()!.dispatchEvent(event);
  }
  const pressShortcut = () => shortcutListeners.forEach((listener) => listener());

  /** Where each stroke on the canvas starts, in order. */
  const inkStarts = () => {
    const starts = new Map<number, { x: number; y: number }>();
    for (const { stroke, from } of game.getInk()) {
      if (!starts.has(stroke)) starts.set(stroke, from);
    }
    return [...starts.values()];
  };
  const startsOf = (strokes: Stroke[]) =>
    fitStrokes({ strokes }, game.canvas.width, game.canvas.height).map((stroke) => stroke[0]);

  /** The next request with `another` waits for the returned function's reply. */
  function holdAnother(): (reply: GetDrawingReply) => void {
    let answer!: (reply: GetDrawingReply) => void;
    getDrawing.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    return (reply) => answer(reply);
  }

  /** ON, "cat" drawn, the button there. */
  async function drawFirst(seconds = 80): Promise<void> {
    stored = { ...ON, ...stored, enabled: true, startDelayMs: ON.startDelayMs };
    await controller.start();
    await startTurn("cat", seconds);
    await waitFor("done");
  }

  beforeEach(() => {
    getDrawing.mockImplementation((word, options) =>
      Promise.resolve<GetDrawingReply>(options?.another ? cross(word) : matched(word)),
    );
  });

  it("is offered from the start of the drawing until the turn ends", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS - 1);
    expect(button()).toBeNull(); // fetched, waiting the start delay
    await wait(1);
    expect(label()).toBe(READY);
    await waitFor("done");
    expect(label()).toBe(READY);

    game.endTurn();
    await wait(0);
    expect(button()).toBeNull();
    pressShortcut();
    await wait(1_000);
    expect(getDrawing).toHaveBeenCalledTimes(1);
    await startTurn("dog");
    expect(button()).toBeNull();
    await wait(DELAY_MS);
    expect(label()).toBe(READY);
  });

  it("after the drawing: clears once, then only the new drawing is on the canvas", async () => {
    await drawFirst();
    expect(inkStarts()).toEqual(startsOf(STROKES));
    statuses = [];
    press();
    await wait(0);
    expect(getDrawing.mock.calls).toEqual([["cat"], ASKED_AGAIN]);
    expect(game.getClears()).toHaveLength(1);
    expect(statuses).toEqual([{ kind: "drawing", word: "cat", progress: 0 }]); // no start delay
    expect(game.getInk()).toHaveLength(1);

    await waitFor("done");
    expect(inkStarts()).toEqual(startsOf(CROSS));
    expect(statuses.map((s) => (s.kind === "drawing" ? s.progress : s.kind))).toEqual([
      0,
      0.5,
      1,
      "done",
    ]);
    expect(game.getClears()).toHaveLength(1);
    expect(label()).toBe(READY);
    expect(game.getErrors()).toEqual([]);
  });

  it("in the middle of a drawing: our pointer is released, then the canvas cleared", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 100); // into the circle
    expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);
    statuses = [];
    press();
    await wait(0);
    expect(game.getClears()).toEqual([{ time: Date.now(), midStroke: false }]);

    await waitFor("done");
    expect(inkStarts()).toEqual(startsOf(CROSS)); // nothing more of the first drawing
    // The cut-short drawing reports nothing: neither "aborted" nor its progress.
    expect(statuses.map((s) => (s.kind === "drawing" ? s.progress : s.kind))).toEqual([
      0,
      0.5,
      1,
      "done",
    ]);
    expect(game.activePointer()).toBeNull();
  });

  it("the shortcut does the same as the button, also without the game's bar", async () => {
    document.querySelector("#game-bar")!.removeAttribute("id");
    await drawFirst();
    expect(button()).toBeNull();
    pressShortcut();
    await wait(0);
    await waitFor("done");
    expect(getDrawing.mock.calls).toEqual([["cat"], ASKED_AGAIN]);
    expect(inkStarts()).toEqual(startsOf(CROSS));
  });

  it("a double click is one press; a second later the next one counts", async () => {
    await drawFirst();
    press();
    press();
    await wait(ANOTHER_MIN_GAP_MS - 1);
    press();
    pressShortcut();
    await wait(0);
    expect(getDrawing).toHaveBeenCalledTimes(2);
    expect(game.getClears()).toHaveLength(1);
    await wait(1);
    press();
    await wait(0);
    expect(getDrawing).toHaveBeenCalledTimes(3);
    expect(game.getClears()).toHaveLength(2);
  });

  it("while a press waits for its drawing, more presses do nothing", async () => {
    await drawFirst();
    const answer = holdAnother();
    press();
    await wait(3 * ANOTHER_MIN_GAP_MS);
    press();
    pressShortcut();
    await wait(0);
    expect(getDrawing).toHaveBeenCalledTimes(2);
    expect(game.getClears()).toEqual([]);
    answer(cross("cat"));
    await wait(0);
    expect(game.getClears()).toHaveLength(1);
  });

  it("a word with one drawing: the button says so, and a press does nothing", async () => {
    getDrawing.mockImplementation(async (word) => ({ ...matched(word), choices: 1 }));
    await drawFirst();
    expect(label()).toBe("No other drawing");
    expect(button()!.getAttribute("aria-disabled")).toBe("true");
    press();
    pressShortcut();
    await wait(1_000);
    expect(getDrawing).toHaveBeenCalledTimes(1);
    expect(game.getClears()).toEqual([]);
  });

  it("under 10 s left: nothing is asked or cleared, and it stays so this turn", async () => {
    await drawFirst();
    clockText().textContent = "9";
    press();
    await wait(0);
    expect(label()).toBe(NO_TIME);
    expect(button()!.getAttribute("aria-disabled")).toBe("true");
    clockText().textContent = "80";
    await wait(ANOTHER_MIN_GAP_MS);
    press();
    pressShortcut();
    await wait(0);
    expect(getDrawing).toHaveBeenCalledTimes(1);
    expect(game.getClears()).toEqual([]);
    expect(statuses.at(-1)).toEqual({ kind: "done", word: "cat" });

    game.endTurn();
    await wait(0);
    await startTurn("dog");
    await waitFor("done");
    expect(label()).toBe(READY);
  });

  it("10 s exactly is enough", async () => {
    await drawFirst();
    clockText().textContent = "10";
    press();
    await wait(0);
    expect(game.getClears()).toHaveLength(1);
  });

  it("planned before clearing: with no time left when the drawing comes, the canvas stays", async () => {
    await drawFirst();
    const answer = holdAnother();
    press();
    await wait(0);
    clockText().textContent = "0";
    answer(cross("cat"));
    await wait(0);
    expect(label()).toBe(NO_TIME);
    expect(game.getClears()).toEqual([]);
    expect(statuses.at(-1)).toEqual({ kind: "done", word: "cat" });
  });

  it("an error reply: the error status, the canvas stays, and it can be pressed again", async () => {
    await drawFirst();
    getDrawing.mockResolvedValueOnce({ error: "The AutoSketch server is busy" });
    press();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "error", message: "The AutoSketch server is busy" });
    expect(game.getClears()).toEqual([]);
    expect(label()).toBe(READY);

    await wait(ANOTHER_MIN_GAP_MS);
    press();
    await wait(0);
    await waitFor("done");
    expect(inkStarts()).toEqual(startsOf(CROSS));
  });

  it("no drawing any more: no-match, the canvas stays", async () => {
    await drawFirst();
    getDrawing.mockResolvedValueOnce({ matched: false, word: "cat", reason: "no-category" });
    press();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "no-match", word: "cat" });
    expect(game.getClears()).toEqual([]);
  });

  it("the turn ends while a press waits: its drawing is dropped", async () => {
    await drawFirst();
    const answer = holdAnother();
    press();
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });
    await startTurn("dog"); // already the next turn
    statuses = [];
    answer(cross("cat"));
    await wait(0);
    expect(statuses).toEqual([]);
    expect(game.getClears()).toEqual([]);
  });

  it("the drawer's word is gone before the detector notices: nothing is cleared", async () => {
    await drawFirst();
    const answer = holdAnother();
    press();
    document.querySelector<HTMLElement>("#game")!.style.display = "none"; // not observed
    answer(cross("cat"));
    await wait(0);
    expect(game.getClears()).toEqual([]);
    expect(statuses.at(-1)).toEqual({ kind: "done", word: "cat" });
  });

  it("the user starts to draw while a press waits: it is dropped, their stroke stays", async () => {
    await drawFirst();
    const answer = holdAnother();
    press();
    game.userPointerDown(400, 300);
    answer(cross("cat"));
    await wait(0);
    expect(game.getClears()).toEqual([]);
    expect(statuses.at(-1)).toEqual({ kind: "done", word: "cat" }); // nothing was under way
    game.userPointerUp();

    await wait(ANOTHER_MIN_GAP_MS);
    press(); // a new press clears it all, the user's stroke too
    await wait(0);
    await waitFor("done");
    expect(inkStarts()).toEqual(startsOf(CROSS));
  });

  it("with stopWhenUserDraws off, that press goes on", async () => {
    stored = { ...stored, stopWhenUserDraws: false };
    await drawFirst();
    const answer = holdAnother();
    press();
    game.userPointerDown(400, 300);
    game.userPointerUp();
    answer(cross("cat"));
    await wait(0);
    expect(game.getClears()).toHaveLength(1);
  });

  it("after the user stopped the drawing, it is still offered", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 100);
    game.userPointerDown(400, 300);
    game.userPointerUp();
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "user-drew" });
    expect(label()).toBe(READY);
    press();
    await wait(0);
    await waitFor("done");
    expect(inkStarts()).toEqual(startsOf(CROSS));
  });

  it.each([
    ["the turn's end", () => game.endTurn(), "turn-ended"],
    [
      "the user's press",
      () => {
        game.userPointerDown(10, 10);
        game.userPointerUp();
      },
      "user-drew",
    ],
  ] as const)("the second drawing stops like the first: %s", async (_, stop, reason) => {
    getDrawing.mockImplementation(async (word) => matched(word)); // the circle again: a long stroke
    await drawFirst();
    press();
    await wait(100);
    expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);
    stop();
    await wait(0);
    expect(game.activePointer()).toBeNull();
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason });
    const sent = canvasEvents().length;
    await wait(10_000);
    expect(canvasEvents()).toHaveLength(sent);
  });

  it("switching OFF: no button and no shortcut at once, and a waiting press is dropped", async () => {
    await drawFirst();
    const answer = holdAnother();
    press();
    change({ enabled: false });
    expect(button()).toBeNull();
    expect(shortcutListeners.size).toBe(0);
    answer(cross("cat"));
    await wait(1_000);
    expect(game.getClears()).toEqual([]);
    expect(statuses.at(-1)).toEqual({ kind: "off" });

    change({ enabled: true });
    expect(shortcutListeners.size).toBe(1);
    controller.stop();
    expect(shortcutListeners.size).toBe(0);
  });

  it("stop() (extension reloaded) takes the button away", async () => {
    await drawFirst();
    controller.stop();
    expect(document.getElementById(ANOTHER_BUTTON_ID)).toBeNull();
    expect(vi.getTimerCount()).toBe(1); // the fake's clock
  });

  it("an unexpected error takes it away", async () => {
    await drawFirst();
    getDrawing.mockResolvedValueOnce(undefined as unknown as GetDrawingReply); // a broken reply
    press();
    await wait(0);
    expect((statuses.at(-1) as { message: string }).message).toMatch(/^AutoSketch hit an error: /);
    expect(button()).toBeNull();
    expect(game.getClears()).toEqual([]);
  });

  describe("the page isn't as expected", () => {
    const actions = () => document.querySelector(".toolbar-group-actions")!;

    it("no Clear control: not offered, and the turn is drawn as before", async () => {
      actions().remove();
      await drawFirst();
      expect(button()).toBeNull();
      pressShortcut();
      await wait(1_000);
      expect(getDrawing).toHaveBeenCalledTimes(1);
      expect(statuses.at(-1)).toEqual({ kind: "done", word: "cat" });
    });

    it("Clear gone since: skribbl.io changed, no longer offered", async () => {
      await drawFirst();
      actions().remove();
      press();
      await wait(0);
      expect(statuses.at(-1)).toEqual(SKRIBBL_CHANGED_STATUS);
      expect(button()).toBeNull();
      game.endTurn();
      await wait(0);
      expect(statuses.at(-1)).toEqual({ kind: "idle" });
    });

    it("the canvas isn't blank after it: nothing is drawn over the first picture", async () => {
      await drawFirst();
      actions().append(actions().firstElementChild!); // Undo is second now
      const sent = canvasEvents().length;
      press();
      await wait(1_000);
      expect(statuses.at(-1)).toEqual(SKRIBBL_CHANGED_STATUS);
      expect(canvasEvents()).toHaveLength(sent);
      expect(button()).toBeNull();
    });

    it.each([
      ["there is no 2D context", "no-context"],
      ["the pixels can't be read", "throws"],
      ["the browser adds noise to them", 252],
    ] as const)("it draws when %s", async (_, pixels) => {
      await drawFirst();
      stubCanvasPixels(pixels);
      press();
      await wait(0);
      await waitFor("done");
      expect(inkStarts()).toEqual(startsOf(CROSS));
    });

    it("the canvas is gone: skribbl.io changed, and nothing goes on", async () => {
      stored = { ...ON };
      await controller.start();
      await startTurn("cat");
      await wait(DELAY_MS + 100);
      const answer = holdAnother();
      press();
      game.canvas.remove();
      answer(cross("cat"));
      await wait(0);
      const reported = statuses.length;
      expect(statuses.at(-1)).toEqual(SKRIBBL_CHANGED_STATUS);
      await wait(2_000);
      expect(statuses).toHaveLength(reported);
    });

    it("the self-check's error takes it away", async () => {
      await drawFirst();
      clockText().remove();
      await wait(SELF_CHECK_GRACE_MS + 1_000);
      expect(statuses.at(-1)).toEqual(SKRIBBL_CHANGED_STATUS);
      expect(button()).toBeNull();
    });
  });

  it.each<[string, () => GetDrawingReply]>([
    ["no-match", () => ({ matched: false, word: "cat", reason: "no-category" })],
    ["an error", () => ({ error: "busy" })],
  ])("never offered after %s", async (_, reply) => {
    stored = { ...ON };
    getDrawing.mockImplementation(async () => reply());
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS * 2);
    expect(button()).toBeNull();
  });

  it("never offered with no time to draw, or after a late start", async () => {
    stored = { ...ON, startDelayMs: [500, 500] };
    await controller.start();
    await startTurn("cat");
    clockText().textContent = "0";
    await wait(500);
    expect(statuses.at(-1)).toEqual({ kind: "no-time", word: "cat" });
    expect(button()).toBeNull();

    change({ enabled: false });
    stubCanvasPixels(0);
    clockText().textContent = "80";
    change({ enabled: true });
    await wait(TURN_DEBOUNCE_MS);
    expect(statuses.at(-1)).toEqual({ kind: "late-start" });
    expect(button()).toBeNull();
  });

  describe("in a Combination turn", () => {
    const WORD = "eye+baseball bat";
    /** How many drawings each part has. */
    async function drawParts(eye: number, bat: number): Promise<void> {
      getDrawing.mockImplementation(async (word, options) => {
        const choices = word === "eye" ? eye : bat;
        return { ...(options?.another && choices > 1 ? cross(word) : matched(word)), choices };
      });
      stored = { ...ON };
      await controller.start();
      await startTurn(WORD);
      await waitFor("done");
    }

    it("asks for both parts and draws them side by side; a part with one is drawn again", async () => {
      await drawParts(1, 2);
      expect(label()).toBe(READY);
      press();
      await wait(0);
      await waitFor("done");
      expect(getDrawing.mock.calls).toEqual([
        ["eye"],
        ["baseball bat"],
        ["eye", { another: true }],
        ["baseball bat", { another: true }],
      ]);
      expect(game.getClears()).toHaveLength(1);
      const { width, height } = game.canvas;
      const fitted = fitSideBySide({ strokes: STROKES }, { strokes: CROSS }, width, height);
      expect(inkStarts()).toEqual(fitted.map((stroke) => stroke[0]));
      expect(statuses.at(-1)).toEqual({ kind: "done", word: WORD });
    });

    it("has nothing else to draw when both parts have one", async () => {
      await drawParts(1, 1);
      expect(label()).toBe("No other drawing");
    });

    it("an error for one part leaves the canvas alone", async () => {
      await drawParts(2, 2);
      getDrawing.mockResolvedValueOnce(cross("eye")).mockResolvedValueOnce({ error: "busy" });
      press();
      await wait(0);
      expect(statuses.at(-1)).toEqual({ kind: "error", message: "busy" });
      expect(game.getClears()).toEqual([]);
    });
  });
});

describe("switched ON mid-turn (lateStart)", () => {
  async function switchOnMidTurn(): Promise<void> {
    await controller.start();
    await startTurn("cat", 40);
    change({ enabled: true, startDelayMs: [DELAY_MS, DELAY_MS] });
    await wait(TURN_DEBOUNCE_MS);
  }

  it("draws when the canvas is blank and ≥ 10 s remain", async () => {
    stubCanvasPixels(255);
    await switchOnMidTurn();
    await waitFor("done");
    expect(game.getSegments().length).toBeGreaterThan(0);
  });

  it.each([
    ["something is drawn", 0],
    ["there is no 2D context", "no-context"],
    ["the pixels can't be read", "throws"],
  ] as const)("late-start when %s, until the turn ends", async (_, pixels) => {
    stubCanvasPixels(pixels);
    await switchOnMidTurn();
    await wait(10_000);

    expect(statuses).toEqual([{ kind: "idle" }, { kind: "late-start" }]);
    expect(getDrawing).not.toHaveBeenCalled();
    expect(pageEvents()).toEqual([]);
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });

    await startTurn("dog"); // the next turn is a normal one
    await waitFor("done");
  });

  it.each([
    ["9", "under 10 s"],
    ["", "a clock that doesn't parse"],
  ])("late-start with the clock at %j (%s), even on a blank canvas", async (text) => {
    stubCanvasPixels(255);
    await controller.start();
    await startTurn("cat", 40);
    clockText().textContent = text;
    change({ enabled: true });
    await wait(TURN_DEBOUNCE_MS);

    expect(statuses.at(-1)).toEqual({ kind: "late-start" });
  });

  it("10 s exactly is enough", async () => {
    stubCanvasPixels(255);
    await controller.start();
    await startTurn("cat", 40);
    clockText().textContent = "10";
    change({ enabled: true });
    await wait(TURN_DEBOUNCE_MS);

    expect(kinds()).toEqual(["idle", "fetching", "drawing"]);
  });

  it("a turn that starts while ON never gets the check", async () => {
    stubCanvasPixels(0);
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await waitFor("done");
  });
});

describe("self-check", () => {
  it("reports skribbl.io changed, holds other statuses back, and shows the newest on recovery", async () => {
    stored = { ...ON };
    const clock = clockText();
    const parent = clock.parentElement!;
    clock.remove();
    await controller.start();
    await wait(SELF_CHECK_GRACE_MS);
    expect(statuses).toEqual([{ kind: "idle" }, SKRIBBL_CHANGED_STATUS]);

    await startTurn("cat"); // no clock: the plan gets 0 s
    await wait(DELAY_MS);
    expect(statuses).toEqual([{ kind: "idle" }, SKRIBBL_CHANGED_STATUS]);

    parent.append(clock);
    await wait(1_000);
    expect(statuses.at(-1)).toEqual({ kind: "no-time", word: "cat" });
  });

  it("recovering between turns goes back to idle", async () => {
    stored = { ...ON };
    const clock = clockText();
    const parent = clock.parentElement!;
    clock.remove();
    await controller.start();
    await wait(SELF_CHECK_GRACE_MS);
    parent.append(clock);
    await wait(1_000);
    expect(statuses).toEqual([{ kind: "idle" }, SKRIBBL_CHANGED_STATUS, { kind: "idle" }]);
  });
});

describe("stop when I draw (T5.4)", () => {
  /** A real press somewhere else than the canvas. */
  function trustedPointerDown(target: Element): void {
    const event = new PointerEvent("pointerdown", {
      bubbles: true,
      button: 0,
      buttons: 1,
      pointerId: 1,
    });
    Object.defineProperty(event, "isTrusted", { value: true });
    target.dispatchEvent(event);
  }

  it("a press mid-stroke: our pointer released first, then the game draws the user's stroke", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 100); // into the circle
    expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);

    game.userPointerDown(400, 300);
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "user-drew" });
    expect(game.activePointer()).toBe(1); // the game took the user's press
    // Our last event is the release (the fake logs the user's press first: it logs at window capture).
    expect(canvasEvents().at(-1)).toMatchObject({
      type: "pointerup",
      pointerId: SYNTHETIC_POINTER_ID,
    });
    expect(game.getSegments().at(-1)).toMatchObject({
      from: { x: 400, y: 300 },
      to: { x: 400, y: 300 },
    });

    const sent = canvasEvents().length;
    game.userPointerUp();
    await wait(10_000);
    expect(canvasEvents()).toHaveLength(sent); // nothing more from us this turn
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "user-drew" }); // until the next turn
    await startTurn("dog");
    await waitFor("done");
  });

  it("a press during the start delay: nothing is drawn", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS / 2);
    game.userPointerDown(10, 10);
    game.userPointerUp();
    await wait(10_000);
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "user-drew" });
    expect(canvasEvents()).toEqual([]);
  });

  it("a press while fetching: the late reply is ignored", async () => {
    stored = { ...ON };
    let answer!: (reply: GetDrawingReply) => void;
    getDrawing.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await controller.start();
    await startTurn("cat");
    game.userPointerDown(10, 10);
    answer(matched("cat"));
    await wait(10_000);
    expect(statuses.at(-1)).toEqual({ kind: "aborted", reason: "user-drew" });
    expect(pageEvents()).toEqual([]);
  });

  it("with stopWhenUserDraws off, the drawing goes on", async () => {
    stored = { ...ON, stopWhenUserDraws: false };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 100);
    game.userPointerDown(400, 300);
    game.userPointerUp();
    await waitFor("done");
    expect(kinds()).not.toContain("aborted");
  });

  it("presses that don't count: our own events, other elements, outside the turn's work", async () => {
    stored = { ...ON };
    await controller.start();
    game.userPointerDown(10, 10); // no turn
    game.userPointerUp();
    await startTurn("cat");
    trustedPointerDown(document.querySelector("#game-toolbar")!); // not the canvas
    await waitFor("done"); // our own pointerdowns didn't count either
    game.userPointerDown(10, 10); // after the drawing
    game.userPointerUp();
    expect(statuses.at(-1)).toEqual({ kind: "done", word: "cat" });
    expect(kinds()).not.toContain("aborted");
  });

  it("listens for presses only while ON", async () => {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const pointerdown = (spy: typeof added) =>
      spy.mock.calls.filter(([type]) => type === "pointerdown").map(([, listener]) => listener);
    await controller.start();
    expect(pointerdown(added)).toEqual([]);
    change({ enabled: true });
    expect(pointerdown(added)).toHaveLength(1);
    change({ enabled: false });
    expect(pointerdown(removed)).toEqual(pointerdown(added));
    change({ enabled: true });
    controller.stop();
    expect(pointerdown(removed)).toEqual(pointerdown(added));
  });
});

describe("an unexpected error in a turn (PRD NFR2)", () => {
  it("ends the turn with an error status instead of an unhandled rejection", async () => {
    stored = { ...ON };
    getDrawing.mockResolvedValueOnce(undefined as unknown as GetDrawingReply); // a broken reply
    await controller.start();
    await startTurn("cat");
    expect(statuses.at(-1)).toMatchObject({ kind: "error" });
    expect((statuses.at(-1) as { message: string }).message).toMatch(/^AutoSketch hit an error: /);
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });
  });
});

describe("errors in the page's callbacks (T6.1)", () => {
  const throwOn = (kind: Status["kind"]) => {
    afterReport = (status) => {
      if (status.kind === kind) throw new Error("report failed");
    };
  };
  const errorStatus: Status = { kind: "error", message: "AutoSketch hit an error: report failed" };

  it("in the turn detector's observer: shown as an error once, and the next turn draws", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await waitFor("done");
    throwOn("idle");
    game.endTurn(); // onTurnEnded reports idle, which throws inside the MutationObserver callback
    await wait(0);
    expect(statuses.slice(-2)).toEqual([{ kind: "idle" }, errorStatus]);

    afterReport = null;
    await startTurn("dog");
    await waitFor("done");
    expect(statuses.filter((status) => status.kind === "error")).toHaveLength(1);
  });

  it("mid-stroke: the turn's drawing stops, our pointer is released, and the error stays until the turn ends", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 60); // into the first stroke
    expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);

    const query = document.querySelector.bind(document);
    vi.spyOn(document, "querySelector").mockImplementation(((selector: string) => {
      if (selector === SELECTORS.wrapper) throw new Error("query failed");
      return query(selector);
    }) as typeof document.querySelector);
    document.querySelector<HTMLElement>(SELECTORS.wordText)!.style.color = "red"; // a mutation
    await wait(TURN_DEBOUNCE_MS);
    expect(statuses.at(-1)).toEqual({
      kind: "error",
      message: "AutoSketch hit an error: query failed",
    });
    expect(game.activePointer()).toBeNull();
    const sent = canvasEvents().length;
    expect(canvasEvents().at(-1)?.type).toBe("pointerup");
    await wait(5_000);
    expect(canvasEvents()).toHaveLength(sent);
    // The self-check meets the same error every second: still one error status.
    expect(statuses.filter((status) => status.kind === "error")).toHaveLength(1);

    vi.restoreAllMocks();
    game.endTurn();
    await wait(0);
    expect(statuses.at(-1)).toEqual({ kind: "idle" });
  });

  it("in the pointerdown listener: the user's press still reaches the game", async () => {
    stored = { ...ON };
    await controller.start();
    await startTurn("cat");
    await wait(DELAY_MS + 60);
    throwOn("aborted");
    game.userPointerDown(100, 100);
    expect(statuses.slice(-2)).toEqual([{ kind: "aborted", reason: "user-drew" }, errorStatus]);
    expect(game.activePointer()).toBe(1);
  });

  it("in the settings listener: switching still happens", async () => {
    stored = { ...ON };
    await controller.start();
    throwOn("off");
    expect(() => change({ enabled: false })).not.toThrow();
    expect(statuses.slice(-2)).toEqual([{ kind: "off" }, errorStatus]);
    await startTurn("cat");
    await wait(5_000);
    expect(canvasEvents()).toEqual([]);
  });
});

describe("settings", () => {
  it("a change made while the settings are being read wins over the read", async () => {
    stored = { ...ON };
    const starting = controller.start();
    change({ enabled: false }); // arrives before readSettings resolves
    await starting;
    await startTurn("cat");
    await wait(5_000);
    expect(kinds()).toEqual([]);
    expect(CountingObserver.created).toBe(0);
  });

  it("stop() before the settings are read: the read is ignored", async () => {
    stored = { ...ON };
    const starting = controller.start();
    controller.stop();
    await starting;
    await startTurn("cat");
    await wait(5_000);
    expect(statuses).toEqual([]);
    expect(CountingObserver.created).toBe(0);
  });

  it("switching on and off repeatedly keeps one set of observers", async () => {
    await controller.start();
    change({ enabled: true });
    // The turn detector's and the word-choice highlight's (spec 07 §3).
    expect(CountingObserver.active.size).toBe(2);
    change({ enabled: true, speed: "natural" }); // not a switch: nothing new
    change({ enabled: false });
    change({ enabled: true });
    expect(kinds()).toEqual(["idle", "off", "idle"]);
    expect(CountingObserver.active.size).toBe(2);
  });
});
