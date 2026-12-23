// T4.6: the content script's state machine (docs/specs/01-architecture.md) on the fake page, with
// fake timers, a fake background (getDrawing, reportStatus) and in-memory settings.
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
import { createController, type Controller } from "../src/content/controller";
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
let getDrawing: Mock<(word: string) => Promise<GetDrawingReply>>;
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
  getDrawing = vi.fn((word: string) => Promise.resolve<GetDrawingReply>(matched(word)));
  resolveWords = vi.fn(() => Promise.resolve<ResolveReply>({ error: "not in these tests" }));
  controller = createController({
    getDrawing: (word) => getDrawing(word),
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
