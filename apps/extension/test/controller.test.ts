// T4.6: the content script's state machine (docs/specs/01-architecture.md) on the fake page, with
// fake timers, a fake background (getDrawing, reportStatus, the shortcut) and in-memory settings.
import {
  DEFAULT_SETTINGS,
  fitSideBySide,
  fitStrokes,
  IMAGE_MARGIN_RATIO,
  NEAR_WHITE,
  planScene,
  planSchedule,
  traceImage,
  type TurnDrawing,
  type GetDrawingReply,
  type ImageDetail,
  type Raster,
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
import type { readImage as readImageType } from "../src/image/read-image";
import { ANOTHER_BUTTON_ID } from "../src/skribbl/another-button";
import {
  HELD_ATTRIBUTE,
  HELD_STYLE_ID,
  IMAGE_NOTE_ID,
  IMAGE_NOTE_TEXTS,
} from "../src/skribbl/image-note";
import { installPointerCaptureShim, SYNTHETIC_POINTER_ID } from "../src/skribbl/pointer-shim";
import { SELECTORS } from "../src/skribbl/selectors";
import { SKRIBBL_CHANGED_STATUS, SELF_CHECK_GRACE_MS } from "../src/skribbl/self-check";
import { TURN_DEBOUNCE_MS } from "../src/skribbl/turn-detector";
import { MARK_ATTRIBUTE, STYLE_ID, WORD_CHOICE_DEBOUNCE_MS } from "../src/skribbl/word-choice";
import { createFakeGame, type FakeGame, type Point } from "./fixtures/fake-game";
import { house, houseScene } from "./fixtures/scene";
import { imageFile, sendClick, sendDrag, sendPaste, type Carried } from "./fixtures/user-input";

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
/** Simple drawings, as before M11; "rich drawings" below has the others. */
const ON: Settings = {
  ...DEFAULT_SETTINGS,
  enabled: true,
  drawingStyle: "simple",
  startDelayMs: [DELAY_MS, DELAY_MS],
};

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
let readImage: Mock<typeof readImageType>;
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
  stored = { ...DEFAULT_SETTINGS, drawingStyle: "simple" };
  listeners = new Set();
  shortcutListeners = new Set();
  getDrawing = vi.fn<ControllerOptions["getDrawing"]>(async (word) => matched(word));
  resolveWords = vi.fn(() => Promise.resolve<ResolveReply>({ error: "not in these tests" }));
  readImage = vi.fn<typeof readImageType>();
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
    readImage: (...args) => readImage(...args),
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

describe("an image for a word with no drawing (spec 09, T10.3)", () => {
  /** 96 × 72 px: black, or that grey, where `dark` says so, else white. */
  function picture(dark: (x: number, y: number) => boolean | number): Raster {
    const [width, height] = [96, 72];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let i = 0; i < width * height; i++) {
      const here = dark(i % width, Math.floor(i / width));
      if (here !== false) data.fill(Number(here === true ? 0 : here), i * 4, i * 4 + 3);
    }
    return { width, height, data };
  }
  const RING = picture((x, y) => Math.abs(Math.hypot(x - 48, y - 36) - 25) < 1.5);
  const BOX = picture((x, y) => {
    const out = Math.max(Math.abs(x - 48) - 30, Math.abs(y - 36) - 20);
    return out <= 0 && out > -3;
  });
  const NOTHING = picture(() => false);
  /** A long black line and two short grey ones: low draws one of them, medium two, high all three. */
  const LEVELS = picture((x, y) => {
    const [row, from] = [Math.floor(y / 24), x - 10];
    if (y % 24 !== 12 && y % 24 !== 13) return false;
    return from >= 0 && from < [70, 9, 6][row]! && (row === 0 || 200);
  });

  /** Where the lines of an image belong: fitted to the canvas with spec 09 §4's margin. */
  const linesOf = (image: Raster, detail: ImageDetail = "medium") => {
    const { width, height } = game.canvas;
    return fitStrokes({ strokes: traceImage(image, detail) }, width, height, IMAGE_MARGIN_RATIO);
  };
  /** What is on the canvas: each stroke's points, as the game took them. */
  const ink = () => {
    const strokes = new Map<number, Point[]>();
    for (const { stroke, from, to } of game.getInk()) {
      const points = strokes.get(stroke);
      if (points === undefined) strokes.set(stroke, [from]);
      else points.push(to);
    }
    return [...strokes.values()];
  };

  const inNote = <T extends Element>(selector: string) =>
    Array.from(
      document.getElementById(IMAGE_NOTE_ID)?.shadowRoot?.querySelectorAll<T>(selector) ?? [],
    );
  /** Which of spec 09 §1's texts the note says; null without a note. */
  const says = () => {
    const text = inNote("[role=status] b")[0]?.textContent;
    return Object.entries(IMAGE_NOTE_TEXTS).find(([, [first]]) => first === text)?.[0] ?? null;
  };
  const answer = (label: "Yes" | "No") => {
    sendClick(inNote("button").find((b) => b.textContent === label)!);
    return wait(0);
  };

  const FILE = imageFile();
  /** The user drops an image, which the browser reads as `result`. */
  async function drop(result: Awaited<ReturnType<typeof readImageType>> = RING): Promise<void> {
    readImage.mockResolvedValueOnce(result);
    sendDrag("drop", game.canvas, { files: [FILE] });
    await wait(0);
  }
  /** The user drops an image; it is read when the returned function is called. */
  function dropSlowly(): (result: Raster) => Promise<void> {
    let read!: (result: Raster) => void;
    readImage.mockImplementationOnce(() => new Promise((resolve) => (read = resolve)));
    sendDrag("drop", game.canvas, { files: [FILE] });
    return async (result) => {
      read(result);
      await wait(0);
    };
  }
  /** The user makes a dot on the canvas. */
  function userDraws(x = 400, y = 300): void {
    game.userPointerDown(x, y);
    game.userPointerUp();
  }
  const undo = () => document.querySelector<HTMLElement>('[data-action="undo"]')!.click();
  const clear = () => document.querySelector<HTMLElement>('[data-action="clear"]')!.click();
  const progress = () => statuses.map((s) => (s.kind === "drawing" ? s.progress : s.kind));

  /** ON, your turn, and no drawing for the word. */
  async function offered(word = "xylophone", seconds = 80): Promise<void> {
    stored = { ...ON, ...stored, enabled: true, startDelayMs: ON.startDelayMs };
    await controller.start();
    await startTurn(word, seconds);
    expect(statuses.at(-1)).toEqual({ kind: "no-match", word });
    expect(says()).toBe("offer");
    statuses = [];
  }
  /** The same with the drawing of an image on the canvas. */
  async function drawn(image = RING): Promise<void> {
    await offered();
    await drop(image);
    await waitFor("done");
    expect(ink()).toEqual(linesOf(image));
    statuses = [];
  }

  beforeEach(() => {
    getDrawing.mockImplementation(async (word) => ({
      matched: false,
      word,
      reason: "no-category",
    }));
  });

  describe("the offer", () => {
    it("is there from no-match until the turn ends, then never for a word with a drawing", async () => {
      await offered();
      game.endTurn();
      await wait(0);
      expect(says()).toBeNull();
      expect(statuses).toEqual([{ kind: "idle" }]);

      getDrawing.mockImplementation(async (word) => matched(word));
      await startTurn("cat");
      await waitFor("done");
      expect(says()).toBeNull();
      expect(sendDrag("drop", game.canvas, { files: [FILE] }).event.defaultPrevented).toBe(false);
      expect(readImage).not.toHaveBeenCalled();
    });

    it.each<[string, () => Promise<void> | void, Status["kind"]]>([
      ["an error", () => void getDrawing.mockResolvedValue({ error: "busy" }), "error"],
      ["your own press while it was looked for", () => userDraws(), "aborted"],
      ["the turn's end while it was looked for", () => game.endTurn(), "aborted"],
    ])("not after %s", async (_, happens, kind) => {
      stored = { ...ON };
      let reply!: (reply: GetDrawingReply) => void;
      getDrawing.mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
      await controller.start();
      await startTurn("xylophone");
      await happens();
      reply(await getDrawing("xylophone"));
      await wait(0);
      expect(statuses.at(-1)?.kind).toBe(kind);
      expect(says()).toBeNull();
    });

    it("not when switched ON too late in the turn", async () => {
      stubCanvasPixels(0);
      await controller.start();
      await startTurn("xylophone");
      change({ enabled: true });
      await wait(TURN_DEBOUNCE_MS);
      expect(statuses.at(-1)).toEqual({ kind: "late-start" });
      expect(says()).toBeNull();
    });

    it.each(["eye+baseball bat", "C++"])(
      "a Combination word (%s) gets one image, across the whole canvas",
      async (word) => {
        await offered(word);
        await drop();
        await waitFor("done");
        expect(ink()).toEqual(linesOf(RING));
        expect(statuses.at(-1)).toEqual({ kind: "done", word });
      },
    );

    it("goes away when the switch goes OFF, and with stop()", async () => {
      await offered();
      change({ enabled: false });
      expect(says()).toBeNull();
      change({ enabled: true });
      await wait(TURN_DEBOUNCE_MS);
      expect(says()).toBe("offer"); // the canvas is blank and there is time: the turn starts late
      controller.stop();
      expect(says()).toBeNull();
      expect(sendPaste(document.body, { files: [FILE] }).defaultPrevented).toBe(false);
    });

    it("goes away while the page isn't as expected, and doesn't open then", async () => {
      await offered();
      const read = dropSlowly();
      clockText().remove();
      await wait(SELF_CHECK_GRACE_MS + 1_000);
      expect(statuses.at(-1)).toEqual(SKRIBBL_CHANGED_STATUS);
      expect(says()).toBeNull();
      userDraws();
      await read(RING);
      expect(says()).toBeNull();
      expect(ink()).toEqual([[{ x: 400, y: 300 }]]);
      game.endTurn();
      await wait(0);
      game.startMyTurn("theremin", 80);
      await wait(TURN_DEBOUNCE_MS);
      expect(getDrawing).toHaveBeenCalledTimes(2);
      expect(says()).toBeNull();
    });

    it("stays without the game's bar: there is no note, but an image is drawn", async () => {
      stored = { ...ON };
      document.querySelector("#game-bar")!.removeAttribute("id");
      await controller.start();
      await startTurn("xylophone");
      expect(says()).toBeNull();
      await drop();
      await waitFor("done");
      expect(ink()).toEqual(linesOf(RING));
    });
  });

  describe("OFF, between turns and without an offer nothing listens", () => {
    /** Whether the page's own drag and paste handling is left alone. */
    const untouched = () =>
      [
        sendDrag("dragenter", game.canvas, { files: [FILE] }).event,
        sendDrag("dragover", document.body, { link: "https://example.com" }).event,
        sendDrag("drop", game.canvas, { files: [FILE] }).event,
        sendPaste(document.body, { files: [FILE] }),
      ].every((event) => !event.defaultPrevented);

    it("so drops and pastes are the page's", async () => {
      await controller.start();
      await startTurn("xylophone");
      expect(untouched()).toBe(true); // OFF
      game.endTurn();
      change({ ...ON });
      await wait(TURN_DEBOUNCE_MS);
      expect(untouched()).toBe(true); // between turns
      getDrawing.mockImplementationOnce(() => new Promise(() => {}));
      await startTurn("xylophone");
      expect(untouched()).toBe(true); // still looking for a drawing
      game.endTurn();
      await wait(0);
      await startTurn("xylophone");
      expect(untouched()).toBe(false);
      game.endTurn();
      await wait(0);
      expect(untouched()).toBe(true);
      expect(document.getElementById(HELD_STYLE_ID)).toBeNull();
    });
  });

  describe("drops and pastes", () => {
    it.each<[string, () => Event]>([
      ["a dropped image", () => sendDrag("drop", document.body, { files: [FILE] }).event],
      ["a pasted image", () => sendPaste(document.body, { files: [FILE] })],
    ])("%s is drawn at once: its lines and nothing else", async (_, give) => {
      await offered();
      readImage.mockResolvedValueOnce(BOX);
      expect(give().defaultPrevented).toBe(true);
      expect(says()).toBe("tracing");
      expect(statuses).toEqual([]);
      await wait(0);
      expect(readImage.mock.calls).toEqual([[FILE, "medium"]]);
      expect(game.getInk()).toHaveLength(1); // no start delay
      expect(says()).toBe("another");

      await waitFor("done");
      const lines = linesOf(BOX);
      expect(ink()).toEqual(lines);
      const told = progress();
      expect(told).toHaveLength(lines.length + 2);
      expect([told[0], ...told.slice(-2)]).toEqual([0, 1, "done"]);
      expect(game.getDroppedMoves()).toEqual([]);
      const { width, height } = game.canvas;
      for (const { x, y } of ink().flat()) {
        expect(x >= 0 && x < width && y >= 0 && y < height).toBe(true);
      }
      expect(game.getClears()).toEqual([]);
      expect(game.activePointer()).toBeNull();
      expect(game.getErrors()).toEqual([]);
      expect(says()).toBe("another");
    });

    it("uses the brush and speed of that moment", async () => {
      await offered();
      change({ brush: 32, speed: "natural" });
      await drop();
      expect(game.getInk().map((s) => s.size)).toEqual([32]);
      await wait(100);
      const [, second, third] = game.getInk();
      expect(third!.time - second!.time).toBeGreaterThanOrEqual(20);
    });

    it.each<[ImageDetail, number]>([
      ["low", 1],
      ["medium", 2],
      ["high", 3],
    ])("with image detail at %s it draws that level's %i lines", async (detail, strokes) => {
      stored = { ...ON, imageDetail: detail };
      await offered();
      await drop(LEVELS);
      await waitFor("done");
      expect(readImage.mock.calls).toEqual([[FILE, detail]]);
      expect(ink()).toEqual(linesOf(LEVELS, detail));
      expect(ink()).toHaveLength(strokes);
    });

    it("a new image detail counts for the next image, and redraws nothing", async () => {
      await offered();
      const read = dropSlowly();
      change({ imageDetail: "high" });
      await read(LEVELS); // its small copy was made for medium
      await waitFor("done");
      expect(ink()).toHaveLength(2);

      statuses = [];
      change({ imageDetail: "low" });
      await wait(1_000);
      expect(ink()).toHaveLength(2);
      expect(statuses).toEqual([]);
      await drop(LEVELS);
      await waitFor("done");
      expect(ink()).toHaveLength(1);
      expect(readImage.mock.calls.map(([, detail]) => detail)).toEqual(["medium", "low"]);
    });

    it("only the user's own count, not those of the page's scripts", async () => {
      await offered();
      const byScript = { trusted: false };
      sendDrag("dragover", game.canvas, { files: [FILE] }, byScript);
      sendDrag("drop", game.canvas, { files: [FILE] }, byScript);
      sendPaste(document.body, { files: [FILE] }, byScript);
      await wait(0);
      expect(readImage).not.toHaveBeenCalled();
      expect(says()).toBe("offer");
    });

    it.each<[string, Carried]>([
      ["text", { text: "hello" }],
      ["text with an image", { files: [FILE], text: "cat.png" }],
    ])("a paste of %s into the chat box is the chat's", async (_, carried) => {
      await offered();
      const chat = document.querySelector("#game-chat input")!;
      expect(sendPaste(chat, carried).defaultPrevented).toBe(false);
      expect(says()).toBe("offer");
      expect(readImage).not.toHaveBeenCalled();
    });

    it("an image pasted without text is drawn, though the cursor is in the chat box", async () => {
      await offered();
      const chat = document.querySelector<HTMLInputElement>("#game-chat input")!;
      const heard = vi.fn();
      chat.addEventListener("paste", heard);
      chat.focus();
      readImage.mockResolvedValueOnce(RING);
      expect(sendPaste(chat, { files: [FILE], html: "<img>" }).defaultPrevented).toBe(true);
      await waitFor("done");
      expect(ink()).toEqual(linesOf(RING));
      expect(heard).not.toHaveBeenCalled();
      expect(chat.value).toBe("");
      expect(document.activeElement).toBe(chat);
    });

    it("held over the page: the note says where to drop it, and the canvas is outlined", async () => {
      await offered();
      sendDrag("dragenter", document.body, { files: [FILE] });
      expect(says()).toBe("held");
      expect(game.canvas.hasAttribute(HELD_ATTRIBUTE)).toBe(true);
      sendDrag("dragleave", document.body, { files: [FILE] });
      expect(says()).toBe("offer");
      sendDrag("dragenter", document.body, { files: [FILE] });
      await drop();
      expect(says()).toBe("another");
      expect(game.canvas.hasAttribute(HELD_ATTRIBUTE)).toBe(false);

      sendDrag("dragenter", document.body, { files: [FILE] });
      game.endTurn();
      await wait(0);
      expect(game.canvas.hasAttribute(HELD_ATTRIBUTE)).toBe(false);
    });

    it.each<[string, () => Promise<void>]>([
      ["not-an-image", () => drop("not-an-image")],
      ["too-big", () => drop("too-big")],
      ["no-lines", () => drop(NOTHING)],
      [
        "not-an-image",
        async () => {
          const files = [new File(["hello"], "notes.txt", { type: "text/plain" })];
          sendDrag("drop", game.canvas, { files });
        },
      ],
      [
        "only-a-link",
        async () => void sendDrag("drop", game.canvas, { link: "https://example.com/cat" }),
      ],
      [
        "no-time",
        () => {
          clockText().textContent = "0";
          return drop();
        },
      ],
    ])(
      "%s: the note says so, nothing is touched, and the next image is drawn",
      async (why, give) => {
        await offered();
        await give();
        expect(says()).toBe(why);
        await wait(500);
        expect(says()).toBe(why);
        expect(pageEvents()).toEqual([]);
        expect(statuses).toEqual([]);

        clockText().textContent = "60";
        await drop();
        await waitFor("done");
        expect(ink()).toEqual(linesOf(RING));
      },
    );

    it("nothing about the image goes to the background, only the status", async () => {
      await drawn();
      await drop("not-an-image");
      expect(getDrawing.mock.calls).toEqual([["xylophone"]]);
      expect(resolveWords).not.toHaveBeenCalled();
      expect(statuses).toEqual([]);
    });

    it("an unexpected error: the error status, and the offer goes away", async () => {
      await offered();
      readImage.mockRejectedValueOnce(new Error("boom"));
      sendDrag("drop", game.canvas, { files: [FILE] });
      await wait(0);
      expect(statuses).toEqual([{ kind: "error", message: "AutoSketch hit an error: boom" }]);
      expect(says()).toBeNull();
      expect(pageEvents()).toEqual([]);
    });

    it.each<[string, () => void]>([
      ["a brush size", () => document.querySelectorAll(".sizes .size").forEach((s) => s.remove())],
      ["the canvas", () => game.canvas.remove()],
    ])("%s is missing: skribbl.io changed, and the offer goes away", async (_, takeAway) => {
      await offered();
      const read = dropSlowly();
      takeAway();
      await read(RING);
      expect(statuses.at(-1)).toEqual(SKRIBBL_CHANGED_STATUS);
      expect(says()).toBeNull();
      expect(canvasEvents()).toEqual([]);
    });
  });

  describe("the newest image wins", () => {
    it("over one that is still being read", async () => {
      await offered();
      const readFirst = dropSlowly();
      await drop(BOX);
      await readFirst(RING);
      await waitFor("done");
      expect(ink()).toEqual(linesOf(BOX));
      expect(game.getClears()).toEqual([]);
    });

    it("over one that is being drawn, which goes on until the new one is ready", async () => {
      await offered();
      await drop(RING);
      await wait(50);
      const readSecond = dropSlowly();
      const before = game.getInk().length;
      expect(says()).toBe("tracing");
      await wait(100);
      expect(game.getInk().length).toBeGreaterThan(before);
      expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);
      statuses = [];
      await readSecond(BOX);
      expect(game.getClears()).toEqual([{ time: Date.now(), midStroke: false }]); // released first
      await waitFor("done");
      expect(ink()).toEqual(linesOf(BOX));
      expect(kinds()).not.toContain("aborted");
    });

    it("an older one that fails later doesn't matter", async () => {
      await offered();
      let failFirst!: (error: Error) => void;
      readImage.mockImplementationOnce(() => new Promise((_, reject) => (failFirst = reject)));
      sendDrag("drop", game.canvas, { files: [FILE] });
      await drop(BOX);
      failFirst(new Error("boom"));
      await waitFor("done");
      expect(kinds()).not.toContain("error");
      expect(ink()).toEqual(linesOf(BOX));
    });

    it("something else dropped instead takes its place too", async () => {
      await offered();
      const readFirst = dropSlowly();
      sendDrag("drop", game.canvas, { link: "https://example.com/cat" });
      await readFirst(RING);
      expect(says()).toBe("only-a-link");
      expect(pageEvents()).toEqual([]);
    });
  });

  describe("what is on the canvas (spec 09 §6)", () => {
    const events = () => pageEvents().length;
    /** Something on the canvas that nobody was seen to draw, until it is cleared. */
    function unseenInk(dark: (x: number, y: number) => boolean): void {
      const { width, height } = game.canvas;
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      for (let i = 0; i < width * height; i++) {
        if (dark(i % width, Math.floor(i / width))) data.fill(0, i * 4, i * 4 + 3);
      }
      const white = new Uint8ClampedArray(data.length).fill(255);
      const getImageData = () => ({ data: game.getClears().length === 0 ? data : white });
      Object.defineProperty(game.canvas, "getContext", { value: () => ({ getImageData }) });
    }

    it.each([255, NEAR_WHITE])("blank (%d): drawn without a question", async (white) => {
      await offered();
      stubCanvasPixels(white); // some browsers change what a page reads a little
      await drop();
      expect(says()).toBe("another");
      expect(game.getClears()).toEqual([]);
    });

    it.each([
      ["undone", undo],
      ["cleared", clear],
    ])("blank again, your drawing was %s: no question", async (_, takeOff) => {
      await offered();
      userDraws();
      takeOff();
      await drop();
      await waitFor("done");
      expect(ink()).toEqual(linesOf(RING));
      await drop(BOX); // and what is on it now is AutoSketch's
      await waitFor("done");
      expect(ink()).toEqual(linesOf(BOX));
    });

    it("AutoSketch's drawing: cleared once and replaced, without a question", async () => {
      await drawn(RING);
      await drop(BOX);
      expect(game.getClears()).toEqual([{ time: Date.now(), midStroke: false }]);
      await waitFor("done");
      expect(ink()).toEqual(linesOf(BOX));
      expect(game.getClears()).toHaveLength(1);
      expect(progress().at(0)).toBe(0);
      expect(kinds()).not.toContain("aborted");
    });

    describe("your own drawing", () => {
      it.each<[string, () => Promise<void> | void]>([
        ["one dot", () => userDraws()],
        [
          "one small dot",
          () => {
            document.querySelector<HTMLElement>(".sizes .size")!.click();
            userDraws(8, 8);
          },
        ],
        [
          "a stroke on top of AutoSketch's drawing",
          async () => {
            await drop(BOX);
            await waitFor("done");
            userDraws();
          },
        ],
        [
          "a stroke that stopped AutoSketch's drawing",
          async () => {
            await drop(RING);
            await wait(100);
            userDraws();
          },
        ],
        ["a line that nobody was seen to draw", () => unseenInk((_, y) => y >= 298 && y < 302)],
        ["the thinnest line", () => unseenInk((x, y) => x === y)],
        ["one pixel", () => unseenInk((x, y) => x === 799 && y === 0)],
      ])("%s: asks first, and nothing is touched before the answer", async (_, make) => {
        await offered();
        await make();
        const [before, sent, clears] = [ink(), events(), game.getClears().length];
        statuses = [];
        await drop(RING);
        expect(says()).toBe("ask");
        await wait(1_000);
        expect(says()).toBe("ask");
        expect([ink(), events(), game.getClears().length]).toEqual([before, sent, clears]);
        expect(statuses).toEqual([]);

        await answer("Yes");
        expect(game.getClears()).toEqual([{ time: Date.now(), midStroke: false }]);
        expect(says()).toBe("another");
        await waitFor("done");
        expect(ink()).toEqual(linesOf(RING));
        expect(game.getClears()).toHaveLength(1);
      });

      it("No: the canvas stays, and the next image asks again", async () => {
        await offered();
        userDraws();
        const [before, sent] = [ink(), events()];
        for (const image of [RING, BOX]) {
          await drop(image);
          expect(says()).toBe("ask");
          await answer("No");
          expect(says()).toBe("offer"); // what it said before
        }
        await wait(1_000);
        expect([ink(), events(), game.getClears(), statuses]).toEqual([before, sent, [], []]);
      });

      it("No, when an image was drawn before: another is still welcome", async () => {
        await drawn(RING);
        userDraws();
        await drop(BOX);
        await answer("No");
        expect(says()).toBe("another");
      });

      it("once replaced, what is on the canvas is AutoSketch's", async () => {
        await offered();
        userDraws();
        await drop(RING);
        await answer("Yes");
        await waitFor("done");
        await drop(BOX);
        expect(says()).toBe("another");
        await waitFor("done");
        expect(ink()).toEqual(linesOf(BOX));
      });

      it("only presses of the primary button draw", async () => {
        await drawn(RING);
        const press = new PointerEvent("pointerdown", { button: 2, bubbles: true });
        Object.defineProperty(press, "isTrusted", { value: true });
        game.canvas.dispatchEvent(press);
        await drop(BOX);
        expect(says()).toBe("another");
      });

      it("while AutoSketch goes on drawing: that goes on until the answer", async () => {
        stored = { ...stored, stopWhenUserDraws: false };
        await offered();
        await drop(RING);
        await wait(50);
        userDraws(); // the game doesn't take it, but it was a press on the canvas
        await drop(BOX);
        expect(says()).toBe("ask");
        const before = game.getInk().length;
        await wait(100);
        expect(game.getInk().length).toBeGreaterThan(before);
        await answer("Yes");
        await waitFor("done");
        expect(ink()).toEqual(linesOf(BOX));
      });
    });

    describe("the question", () => {
      async function asked(): Promise<void> {
        await offered();
        userDraws();
        await drop(RING);
        expect(says()).toBe("ask");
      }

      it("only real clicks count", async () => {
        await asked();
        for (const button of inNote<HTMLElement>("button")) {
          sendClick(button, { trusted: false });
          button.click();
        }
        await wait(0);
        expect(says()).toBe("ask");
        expect(game.getClears()).toEqual([]);
      });

      it.each<[string, () => void]>([
        ["the turn", () => game.endTurn()],
        ["the switch", () => change({ enabled: false })],
        ["an error", () => listeners.forEach((listener) => listener(null as unknown as Settings))],
      ])("goes away with %s, and nothing comes of it", async (_, happens) => {
        await asked();
        const [yes] = inNote("button");
        const sent = events();
        happens();
        await wait(0);
        expect(says()).toBeNull();
        sendClick(yes!);
        await wait(1_000);
        expect(events()).toBe(sent);
        expect(game.getClears()).toEqual([]);
      });

      it("a newer image takes the place of the one that waits", async () => {
        await asked();
        const read = dropSlowly();
        expect(says()).toBe("tracing");
        await read(BOX);
        expect(says()).toBe("ask");
        await answer("Yes");
        await waitFor("done");
        expect(ink()).toEqual(linesOf(BOX));
        expect(game.getClears()).toHaveLength(1);
      });

      it("something else dropped takes its place too", async () => {
        await asked();
        const [yes] = inNote("button");
        sendDrag("drop", game.canvas, { link: "https://example.com/cat" });
        expect(says()).toBe("only-a-link");
        sendClick(yes!);
        await wait(0);
        expect(game.getClears()).toEqual([]);
      });

      it("stays while you go on drawing", async () => {
        await asked();
        userDraws(100, 100);
        expect(says()).toBe("ask");
        await answer("Yes");
        await waitFor("done");
        expect(ink()).toEqual(linesOf(RING));
      });

      it("Yes twice is one Yes", async () => {
        await asked();
        const [yes] = inNote("button");
        sendClick(yes!);
        sendClick(yes!);
        await wait(0);
        await waitFor("done");
        expect(game.getClears()).toHaveLength(1);
        expect(ink()).toEqual(linesOf(RING));
      });

      it("Yes with under 10 s left touches nothing; with 10 s it counts", async () => {
        await asked();
        const sent = events();
        clockText().textContent = "9";
        await answer("Yes");
        expect(says()).toBe("no-time");
        expect(events()).toBe(sent);
        clockText().textContent = "10";
        await drop(RING);
        await answer("Yes");
        expect(game.getClears()).toHaveLength(1);
      });

      it("Yes after you cleared the canvas yourself: just drawn, also with 9 s left", async () => {
        await asked();
        clear();
        clockText().textContent = "9";
        await answer("Yes");
        await waitFor("done");
        expect(ink()).toEqual(linesOf(RING));
        expect(game.getClears()).toHaveLength(1); // yours
      });
    });

    it.each([
      ["AutoSketch's drawing", () => drawn(BOX)],
      [
        "your own",
        async () => {
          await offered();
          userDraws();
        },
      ],
    ])(
      "over %s with under 10 s left, or without Clear, nothing is asked or touched",
      async (_, make) => {
        await make();
        const [before, sent] = [ink(), events()];
        clockText().textContent = "9";
        await drop(RING);
        expect(says()).toBe("no-time");
        clockText().textContent = "10";
        document.querySelector(".toolbar-group-actions")!.remove();
        await drop(RING);
        expect(says()).toBe("clear-first");
        await wait(500);
        expect([ink(), events(), game.getClears(), statuses]).toEqual([before, sent, [], []]);
      },
    );

    it("blank, neither matters", async () => {
      await offered();
      clockText().textContent = "9";
      document.querySelector(".toolbar-group-actions")!.remove();
      await drop(RING);
      await waitFor("done");
      expect(ink()).toEqual(linesOf(RING));
    });

    it("Clear doesn't clear: skribbl.io changed, and nothing is drawn over what is there", async () => {
      await drawn(BOX);
      const actions = document.querySelector(".toolbar-group-actions")!;
      actions.append(document.createElement("div"));
      actions.children[2]!.className = "tool";
      actions.append(actions.children[1]!); // the second one does nothing now
      const drawnOn = canvasEvents().length;
      await drop(RING);
      await wait(500);
      expect(statuses).toEqual([SKRIBBL_CHANGED_STATUS]);
      expect(says()).toBeNull();
      expect(canvasEvents()).toHaveLength(drawnOn);
      expect(ink()).toEqual(linesOf(BOX));
    });

    it.each(["no-context", "throws"] as const)(
      "pixels that can't be read (%s): blank until AutoSketch or you have drawn",
      async (pixels) => {
        stubCanvasPixels(pixels);
        await offered();
        await drop(RING);
        await waitFor("done");
        expect(game.getClears()).toEqual([]);
        await drop(BOX);
        await waitFor("done");
        expect(game.getClears()).toHaveLength(1);
        expect(ink()).toEqual(linesOf(BOX));
        userDraws();
        await drop(RING);
        expect(says()).toBe("ask");

        game.endTurn();
        await wait(0);
        await startTurn("theremin");
        userDraws(); // the first thing on it is yours
        await drop(RING);
        expect(says()).toBe("ask");
      },
    );
  });

  describe("stopping", () => {
    it.each<[string, () => void, string | null, Status[]]>([
      ["the turn's end", () => game.endTurn(), null, [{ kind: "idle" }]],
      ["the switch", () => change({ enabled: false }), null, [{ kind: "off" }]],
      ["your own press", () => userDraws(), "offer", []],
    ])("%s while the image is read: nothing is drawn", async (_, stop, note, reported) => {
      await offered();
      const read = dropSlowly();
      stop();
      await wait(0);
      expect(says()).toBe(note);
      const sent = pageEvents().length;
      await read(RING);
      await wait(1_000);
      expect(pageEvents()).toHaveLength(sent);
      expect(statuses).toEqual(reported);
    });

    it("the drawer's word is gone before the detector notices: nothing is drawn", async () => {
      await offered();
      const read = dropSlowly();
      document.querySelector<HTMLElement>("#game")!.style.display = "none"; // not observed
      await read(RING);
      expect(pageEvents()).toEqual([]);
      expect(statuses).toEqual([]);
    });

    it("with stopWhenUserDraws off, a press leaves the image; it then asks", async () => {
      stored = { ...stored, stopWhenUserDraws: false };
      await offered();
      const read = dropSlowly();
      userDraws();
      expect(says()).toBe("tracing");
      await read(RING);
      expect(says()).toBe("ask");
    });

    it.each<[string, () => void, string | null, Status]>([
      ["the turn's end", () => game.endTurn(), null, { kind: "aborted", reason: "turn-ended" }],
      ["the switch", () => change({ enabled: false }), null, { kind: "off" }],
      ["your own press", () => userDraws(), "another", { kind: "aborted", reason: "user-drew" }],
    ])("%s while it is drawn: stops at once", async (_, stop, note, status) => {
      await offered();
      await drop(RING);
      await wait(100);
      expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);
      stop();
      await wait(0);
      expect(game.activePointer()).toBeNull();
      const sent = canvasEvents().length;
      expect(statuses.at(-1)).toEqual(status);
      expect(says()).toBe(note);
      await wait(5_000);
      expect(canvasEvents()).toHaveLength(sent);
      expect(statuses.at(-1)).toEqual(status);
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

  // Brave changes pixel reads a little: a blank canvas has some 254 in it.
  it.each([255, 254, NEAR_WHITE])(
    "draws when the canvas is blank (%d) and ≥ 10 s remain",
    async (white) => {
      stubCanvasPixels(white);
      await switchOnMidTurn();
      await waitFor("done");
      expect(game.getSegments().length).toBeGreaterThan(0);
    },
  );

  it.each([
    ["something is drawn", 0],
    ["something light is drawn", NEAR_WHITE - 1],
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

describe("rich drawings (spec 11 §10, T11.6)", () => {
  const RICH: Settings = { ...ON, drawingStyle: "rich" };
  const BLACK_BRUSH = { tool: "brush", color: "rgb(0, 0, 0)", size: 10 };
  const RED = "rgb(239, 19, 11)";
  const WHOLE = { width: 800, height: 600, brush: 10 } as const;
  const HALF = { width: 400, height: 600, brush: 10, alone: true } as const;

  /** The background's answer: the house, in its scene if one is asked for. */
  const rich: ControllerOptions["getDrawing"] = async (word, options) => {
    const drawing = house("house-1");
    const reply = { ...matched(word), drawing };
    if (options?.scene === undefined) return reply;
    const { width, height } = options.scene;
    return { ...reply, scene: { width, height, steps: houseScene(options.scene).steps } };
  };
  const colours = () => new Set(game.getInk().map(({ color }) => color));
  /** Where the outline starts, if it is drawn alone. */
  const outlineStarts = () => fitStrokes(house("house-1"), 800, 600).map(([first]) => first);
  const inkStarts = () => {
    const starts = new Map<number, Point>();
    for (const { stroke, from } of game.getInk()) {
      if (!starts.has(stroke)) starts.set(stroke, from);
    }
    return [...starts.values()];
  };

  beforeEach(() => {
    getDrawing.mockImplementation(rich);
    stored = { ...RICH };
  });

  it("asks for a scene for the page's canvas, draws it and says done", async () => {
    await controller.start();
    await startTurn("house");
    await waitFor("done");
    expect(getDrawing.mock.calls).toEqual([["house", { scene: WHOLE }]]);
    const { canvas, steps } = houseScene(WHOLE);
    expect(game.getPixels().every((value, i) => value === canvas.data[i])).toBe(true);
    expect(game.getFills()).toHaveLength(steps.filter(({ tool }) => tool === "fill").length);
    expect(game.getToolbar()).toEqual(BLACK_BRUSH);
    expect(statuses.at(-1)).toEqual({ kind: "done", word: "house" });
  });

  it("Simple: no scene is asked for, and one that comes anyway isn't drawn", async () => {
    stored = { ...ON };
    const scene = { ...WHOLE, steps: houseScene(WHOLE).steps };
    getDrawing.mockImplementation(
      async (word) => ({ ...(await rich(word)), scene }) as TurnDrawing,
    );
    await controller.start();
    await startTurn("house");
    await waitFor("done");
    expect(getDrawing.mock.calls).toEqual([["house"]]);
    expect(inkStarts()).toEqual(outlineStarts());
    expect(game.getFills()).toEqual([]);
  });

  it.each<[string, () => void]>([
    [
      "the style is changed to Simple during the start delay",
      () => change({ drawingStyle: "simple" }),
    ],
    [
      "the toolbar lacks one of its colours",
      () => {
        document.querySelector(`.color[style*="${RED}"]`)!.remove();
      },
    ],
    ["the toolbar has no fill tool", () => document.querySelector('[data-tool="fill"]')!.remove()],
  ])("an outline, as before, if %s", async (_, happens) => {
    await controller.start();
    await startTurn("house");
    happens();
    await waitFor("done");
    expect(inkStarts()).toEqual(outlineStarts());
    expect(game.getFills()).toEqual([]);
    expect(colours()).toEqual(new Set(["rgb(0, 0, 0)"]));
  });

  it("an outline if the canvas has another size than the scene is for", async () => {
    await controller.start();
    await startTurn("house");
    game.canvas.width = 400;
    await waitFor("done");
    const expected = fitStrokes(house("house-1"), 400, 600).map(([first]) => first);
    expect(inkStarts()).toEqual(expected);
    expect(game.getFills()).toEqual([]);
  });

  it("a word without a scene is an outline", async () => {
    getDrawing.mockImplementation(async (word) => rich(word));
    await controller.start();
    await startTurn("house");
    await waitFor("done");
    expect(inkStarts()).toEqual(outlineStarts());
  });

  it("with little time left, what surrounds the house is left out, the least important first", async () => {
    stored = { ...RICH, speed: "natural" };
    const { steps } = houseScene(WHOLE);
    /** What fits when the clock shows `secondsLeft`. */
    const planned = (secondsLeft: number) =>
      planScene(steps, { secondsLeft, speed: "natural", random: () => 0.5 }).steps;
    const seconds = Array.from({ length: 40 }, (_, i) => 40 - i);
    const some = seconds.find((s) => planned(s).length < steps.length)!;
    const few = seconds.findLast((s) => planned(s).some(({ layer }) => layer === "subject"))!;
    expect(planned(few).length).toBeLessThan(planned(some).length);
    await controller.start();
    for (const left of [some, few]) {
      const events = canvasEvents().length;
      await startTurn("house", left + 1); // a second of it is the start delay
      await waitFor("done");
      const presses = canvasEvents().slice(events);
      const expected = planned(left);
      expect(presses.filter(({ type }) => type === "pointerdown")).toHaveLength(expected.length);
      expect(expected.some(({ layer }) => layer === "details")).toBe(false);
      game.endTurn();
      await wait(TURN_DEBOUNCE_MS);
    }
  });

  it("a Combination word: each part in its half with its fills, without anything around", async () => {
    await controller.start();
    await startTurn("house+hut");
    await waitFor("done");
    expect(getDrawing.mock.calls).toEqual([
      ["house", { scene: HALF }],
      ["hut", { scene: HALF }],
    ]);
    const { canvas } = houseScene(HALF);
    const pixels = game.getPixels();
    let wrong = 0;
    for (let y = 0; y < 600; y++) {
      for (let x = 0; x < 800; x++) {
        for (const c of [0, 1, 2]) {
          const expected = canvas.data[(y * 400 + (x % 400)) * 4 + c];
          if (pixels[(y * 800 + x) * 4 + c] !== expected) wrong += 1;
        }
      }
    }
    expect(wrong).toBe(0);
    expect(new Set(game.getFills().map(({ color }) => color))).toEqual(new Set([RED]));
  });

  it("a Combination word with a scene for one part: the other is an outline in black", async () => {
    getDrawing.mockImplementation((word, options) =>
      word === "hut" ? rich(word) : rich(word, options),
    );
    await controller.start();
    await startTurn("hut+house");
    await waitFor("done");
    const simple = fitSideBySide(house("a"), house("b"), 800, 600).map(([first]) => first);
    expect(inkStarts()).toEqual(simple);
    expect(game.getFills().every(({ point }) => point.x >= 400)).toBe(true);
    expect(game.getFills().length).toBeGreaterThan(0);
  });

  it("Draw another clears the canvas and draws the next picture in its scene", async () => {
    await controller.start();
    await startTurn("house");
    await waitFor("done");
    shortcutListeners.forEach((listener) => listener());
    await wait(0);
    await waitFor("done");
    expect(getDrawing.mock.lastCall).toEqual(["house", { another: true, scene: WHOLE }]);
    expect(game.getClears()).toHaveLength(1);
    const { canvas } = houseScene(WHOLE);
    expect(game.getPixels().every((value, i) => value === canvas.data[i])).toBe(true);
  });

  it("Draw another in the middle of a scene: its pointer and colours are gone before the clear", async () => {
    await controller.start();
    await startTurn("house");
    await wait(DELAY_MS + 600);
    expect(game.getFills().length).toBeGreaterThan(0);
    shortcutListeners.forEach((listener) => listener());
    await wait(0);
    expect(game.getClears()).toEqual([expect.objectContaining({ midStroke: false })]);
    await waitFor("done");
    const { canvas } = houseScene(WHOLE);
    expect(game.getPixels().every((value, i) => value === canvas.data[i])).toBe(true);
  });

  it.each<[string, () => void, Status]>([
    ["the switch", () => change({ enabled: false }), { kind: "off" }],
    ["the turn's end", () => game.endTurn(), { kind: "aborted", reason: "turn-ended" }],
    ["your press", () => game.userPointerDown(20, 20), { kind: "aborted", reason: "user-drew" }],
  ])(
    "%s in the middle of a scene: stops at once, with brush and black",
    async (_, stop, status) => {
      await controller.start();
      await startTurn("house");
      await wait(DELAY_MS + 600);
      expect(statuses.at(-1)?.kind).toBe("drawing");
      const fills = game.getFills().length;
      stop();
      await wait(0);
      expect(game.getToolbar()).toEqual(BLACK_BRUSH);
      expect(game.activePointer()).not.toBe(SYNTHETIC_POINTER_ID);
      expect(statuses.at(-1)).toEqual(status);
      const events = pageEvents().length;
      await wait(5_000);
      expect(pageEvents()).toHaveLength(events);
      expect(game.getFills()).toHaveLength(fills);
    },
  );
});
