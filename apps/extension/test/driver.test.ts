// T4.5: the drawing driver on the fake page (docs/specs/03-drawing-engine.md §5). Includes spec 06
// §2 tests 2–4, the task's acceptance criteria.
import {
  fitStrokes,
  planSchedule,
  seededRandom,
  type DrawPlan,
  type Point,
  type Speed,
  type Stroke,
} from "@autosketch/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawPlan, type DrawOptions } from "../src/drawing/driver";
import { installPointerCaptureShim, SYNTHETIC_POINTER_ID } from "../src/skribbl/pointer-shim";
import { createTurnDetector, TURN_DEBOUNCE_MS } from "../src/skribbl/turn-detector";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

const RED = "rgb(230, 40, 30)";

/** A cat-ish Quick, Draw! drawing (0–255): a 48-point head, two ears, three whiskers, an eye dot. */
const DRAWING: { strokes: Stroke[] } = {
  strokes: [
    [
      Array.from({ length: 48 }, (_, i) => Math.round(128 + 90 * Math.cos((2 * Math.PI * i) / 47))),
      Array.from({ length: 48 }, (_, i) => Math.round(140 + 90 * Math.sin((2 * Math.PI * i) / 47))),
    ],
    [
      [60, 75, 100],
      [80, 10, 60],
    ],
    [
      [156, 181, 196],
      [60, 10, 80],
    ],
    [
      [20, 100],
      [150, 160],
    ],
    [
      [20, 100],
      [180, 175],
    ],
    [
      [156, 236],
      [160, 150],
    ],
    [[100], [120]],
  ],
};

let game: FakeGame;
/** Added to the fake clock to simulate a stalled event loop. */
let skew = 0;
const now = () => Date.now() + skew;

beforeEach(() => {
  vi.useFakeTimers();
  skew = 0;
  game = createFakeGame({ now, toolbar: { tool: "fill", color: RED, size: 40 } });
  installPointerCaptureShim(); // after the fake, which replaces the capture methods; dispose() restores them
  game.startMyTurn("cat", 80);
});

afterEach(() => {
  game.dispose();
  vi.useRealTimers();
});

function makePlan(speed: Speed = "fast"): DrawPlan {
  const strokes = fitStrokes(DRAWING, game.canvas.width, game.canvas.height);
  return planSchedule(strokes, { secondsLeft: 80, speed, random: seededRandom(1) });
}

function draw(plan: DrawPlan, options: Partial<DrawOptions> = {}) {
  const controller = new AbortController();
  const progress: number[] = [];
  const done = drawPlan(plan, {
    canvas: game.canvas,
    signal: controller.signal,
    size: 10,
    now,
    onProgress: (value) => progress.push(value),
    ...options,
  });
  const settled = { at: NaN };
  void done.then(() => (settled.at = now()));
  return { controller, done, progress, settled };
}

const canvasEvents = () => game.getEvents().filter((e) => e.target === "canvas");
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** The segments the plan should produce: per stroke, the pointerdown's dot, then one per move. */
function expectedSegments(plan: DrawPlan) {
  return plan.strokes.flatMap((stroke, i) =>
    stroke.map((to, j) => ({ stroke: i, from: stroke[j - 1] ?? to, to })),
  );
}
const drawnSegments = () =>
  game.getSegments().map(({ stroke, from, to }) => ({ stroke, from, to }));

/** Starts the turn detector on the fake page, aborting the drawing when the turn ends (as T4.6 will). */
async function detectTurnEnd(controller: AbortController) {
  const detector = createTurnDetector({
    onTurnStarted: () => {},
    onTurnEnded: () => controller.abort("turn-ended"),
    now,
  });
  detector.start();
  await vi.advanceTimersByTimeAsync(TURN_DEBOUNCE_MS);
  expect(detector.currentTurn()?.word).toBe("cat");
  return detector;
}

describe("drawPlan", () => {
  it("spec 06 §2 test 2: every point drawn, none dropped by the throttle, all inside the canvas", async () => {
    const plan = makePlan();
    const { done, progress } = draw(plan);
    await vi.advanceTimersByTimeAsync(plan.estimatedMs);
    const result = await done;

    const total = sum(plan.strokes.map((s) => s.length));
    expect(result).toEqual({
      outcome: "done",
      pointsDrawn: total,
      totalPoints: total,
      wasHidden: false,
    });
    expect(drawnSegments()).toEqual(expectedSegments(plan)); // exact pixels, so the mapping round-trips
    expect(game.getDroppedMoves()).toEqual([]);
    expect(game.getErrors()).toEqual([]);
    for (const { to } of game.getSegments()) {
      expect(to.x).toBeGreaterThanOrEqual(0);
      expect(to.x).toBeLessThan(game.canvas.width);
      expect(to.y).toBeGreaterThanOrEqual(0);
      expect(to.y).toBeLessThan(game.canvas.height);
    }
    expect(new Set(game.getSegments().map((s) => `${s.color} ${s.size}`))).toEqual(
      new Set(["rgb(0, 0, 0) 10"]),
    );
    expect(game.getToolbar().tool).toBe("brush");
    expect(progress).toHaveLength(plan.strokes.length);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(1);
    expect(canvasEvents().every((e) => e.pointerId === SYNTHETIC_POINTER_ID)).toBe(true);
    // Spec 02 §4's template: moves carry button -1, presses and releases button 0.
    expect(new Set(canvasEvents().map((e) => `${e.type} ${e.button}`))).toEqual(
      new Set(["pointerdown 0", "pointermove -1", "pointerup 0"]),
    );
    expect(canvasEvents().at(-1)?.type).toBe("pointerup");
    expect(game.activePointer()).toBeNull();
  });

  it("keeps to the plan's timings: each move after its gap, each pause between strokes", async () => {
    const plan = makePlan("natural");
    const started = now();
    const { done, settled } = draw(plan);
    await vi.advanceTimersByTimeAsync(plan.estimatedMs);
    expect((await done).outcome).toBe("done");

    const moves = canvasEvents().filter((e) => e.type === "pointermove");
    expect(moves.map((e) => e.time - started)).toEqual(
      plan.gapMs.flatMap((gaps, i) => {
        const before = sum(plan.gapMs.slice(0, i).flat()) + sum(plan.pauseMs.slice(0, i));
        return gaps.map((_, j) => before + sum(gaps.slice(0, j + 1)));
      }),
    );
    const lastPause = plan.pauseMs.at(-1) ?? 0; // no wait after the last stroke
    expect((canvasEvents().at(-1)?.time ?? 0) - started).toBe(
      sum(plan.gapMs.flat()) + sum(plan.pauseMs) - lastPause,
    );
    expect(settled.at).toBe(canvasEvents().at(-1)?.time);
  });

  it("hits exact pixels on a scaled canvas that moves between strokes", async () => {
    game.setCanvasRect({ left: 213, top: 151, width: 672, height: 504 }); // 0.84, as seen live
    const plan = makePlan();
    const { done } = draw(plan, {
      onProgress: (value) => {
        if (value < 1)
          game.setCanvasRect({ left: 13 + value * 300, top: 400, width: 336, height: 252 });
      },
    });
    await vi.advanceTimersByTimeAsync(plan.estimatedMs);
    expect((await done).outcome).toBe("done");
    expect(drawnSegments()).toEqual(expectedSegments(plan));
  });

  describe.each([
    ["spec 06 §2 test 3: the turn ends", "turn-ended", () => game.endTurn()],
    ["spec 06 §2 test 4: the switch goes OFF", "switched-off", undefined],
  ] as const)("%s mid-stroke", (_, reason, end) => {
    it("stops within 50 ms; the last event is our pointerup; nothing after", async () => {
      const plan = makePlan();
      const { controller, done, settled } = draw(plan);
      const detector = await detectTurnEnd(controller);
      await vi.advanceTimersByTimeAsync(200);
      expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID); // mid-stroke: our pointer is down

      const endedAt = now();
      if (end) end();
      else {
        detector.stop(); // what the content script does on OFF (spec 05 §3)
        controller.abort("switched-off");
      }
      await vi.advanceTimersByTimeAsync(50);
      const result = await done;
      expect(result).toMatchObject({ outcome: "aborted", reason });
      expect(result.pointsDrawn).toBeLessThan(result.totalPoints);
      expect(settled.at).toBe(endedAt); // the pending wait ends on abort

      const last = canvasEvents().at(-1);
      expect(last).toMatchObject({ type: "pointerup", pointerId: SYNTHETIC_POINTER_ID });
      expect((last?.time ?? Infinity) - endedAt).toBeLessThanOrEqual(50);
      expect(game.activePointer()).toBeNull();

      const count = game.getEvents().length;
      await vi.advanceTimersByTimeAsync(plan.estimatedMs);
      expect(game.getEvents()).toHaveLength(count);
      detector.stop();
    });
  });

  it("aborted during a pause: no pointer is down, so it just stops", async () => {
    const plan = makePlan("natural");
    let abortedAt = NaN;
    const { controller, done, settled } = draw(plan, {
      onProgress: () => {
        abortedAt = now();
        controller.abort("switched-off"); // right after the first stroke's pointerup
      },
    });
    await vi.advanceTimersByTimeAsync(plan.estimatedMs);
    expect(await done).toMatchObject({
      outcome: "aborted",
      reason: "switched-off",
      pointsDrawn: plan.strokes[0]?.length,
    });
    expect(game.getSegments().every((s) => s.stroke === 0)).toBe(true);
    expect(settled.at).toBe(abortedAt); // not after the 120–300 ms pause
    expect(canvasEvents().at(-1)?.type).toBe("pointerup");
  });

  it("aborted mid-stroke: the pointerup goes out inside abort(), before anything else runs", async () => {
    const plan = makePlan();
    const { controller, done } = draw(plan);
    await vi.advanceTimersByTimeAsync(100); // into the first stroke
    expect(game.activePointer()).toBe(SYNTHETIC_POINTER_ID);
    controller.abort("user-drew");
    expect(game.activePointer()).toBeNull(); // synchronously, not a microtask later (spec 02 §7)
    expect(await done).toMatchObject({ outcome: "aborted", reason: "user-drew" });
    expect(canvasEvents().filter((e) => e.type === "pointerup")).toHaveLength(1);
  });

  it("aborted while our own pointerdown is being dispatched: still released", async () => {
    const plan = makePlan();
    const { controller, done } = draw(plan);
    // The first press went out synchronously; something on the page reacts to the next one (the
    // second stroke's) by aborting, before the driver listens for the abort.
    game.canvas.addEventListener("pointerdown", () => controller.abort("turn-ended"), {
      once: true,
    });
    await vi.advanceTimersByTimeAsync(plan.estimatedMs);
    expect(await done).toMatchObject({
      outcome: "aborted",
      pointsDrawn: plan.strokes[0]!.length + 1,
    });
    expect(game.activePointer()).toBeNull();
    expect(
      canvasEvents()
        .slice(-2)
        .map((e) => e.type),
    ).toEqual(["pointerdown", "pointerup"]);
  });

  it("already aborted: dispatches nothing at all, not even toolbar events", async () => {
    const plan = makePlan();
    const controller = new AbortController();
    controller.abort("switched-off");
    const result = await drawPlan(plan, {
      canvas: game.canvas,
      signal: controller.signal,
      size: 10,
      now,
    });
    expect(result).toMatchObject({ outcome: "aborted", reason: "switched-off", pointsDrawn: 0 });
    expect(game.getEvents()).toEqual([]);
    expect(game.getToolbar()).toEqual({ tool: "fill", color: RED, size: 40 });
  });

  it("checks it's still my turn before each stroke", async () => {
    const plan = makePlan();
    let strokesDone = 0;
    const { done } = draw(plan, {
      stillMyTurn: () => strokesDone < 2,
      onProgress: () => strokesDone++,
    });
    await vi.advanceTimersByTimeAsync(plan.estimatedMs);
    expect((await done).outcome).toBe("not-my-turn");
    expect(new Set(game.getSegments().map((s) => s.stroke))).toEqual(new Set([0, 1]));
    expect(game.activePointer()).toBeNull();
  });

  it.each([
    ["mid-stroke: later moves catch up", () => 300],
    ["at a stroke's end: the pause shrinks", (plan: DrawPlan) => sum(plan.gapMs[0] ?? []) - 10],
  ])("after a stall %s; moves never less than 13 ms apart; ends on plan", async (_, stallAt) => {
    const plan = makePlan("natural");
    const started = now();
    setTimeout(() => (skew += 250), stallAt(plan)); // the clock jumps 250 ms, as after a long task
    const { done } = draw(plan);
    await vi.advanceTimersByTimeAsync(plan.estimatedMs);
    expect((await done).outcome).toBe("done");

    expect(game.getDroppedMoves()).toEqual([]);
    const moves = canvasEvents().filter((e) => e.type === "pointermove");
    const gaps = moves.slice(1).map((e, i) => e.time - (moves[i]?.time ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(13);
    expect(gaps.some((gap) => gap > 250)).toBe(true); // the stall happened mid-stroke
    // Lateness doesn't add up: the drawing ends when the plan said, not 250 ms later.
    const planned = sum(plan.gapMs.flat()) + sum(plan.pauseMs) - (plan.pauseMs.at(-1) ?? 0);
    expect((canvasEvents().at(-1)?.time ?? 0) - started).toBe(planned);
  });

  it("waits again when a timer fires early, so moves stay at least 13 ms apart", async () => {
    // Browsers can run a timer slightly before performance.now() reaches its time. Every other
    // timer here fires 1 ms early, so an early move would come 12 ms after an on-time one.
    const fakeSetTimeout = globalThis.setTimeout;
    let calls = 0;
    const early = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(((handler: () => void, ms = 0) =>
        fakeSetTimeout(
          handler,
          ms > 1 && calls++ % 2 === 0 ? ms - 1 : ms,
        )) as unknown as typeof setTimeout);
    try {
      const plan = makePlan();
      const { done } = draw(plan);
      await vi.advanceTimersByTimeAsync(plan.estimatedMs);
      expect((await done).outcome).toBe("done");
      const moves = canvasEvents().filter((e) => e.type === "pointermove");
      const gaps = moves.slice(1).map((e, i) => e.time - (moves[i]?.time ?? 0));
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(13);
    } finally {
      early.mockRestore();
    }
  });

  it("keeps drawing in a hidden tab, and says it was hidden", async () => {
    const plan = makePlan();
    const { done } = draw(plan);
    await vi.advanceTimersByTimeAsync(100);
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
    try {
      await vi.advanceTimersByTimeAsync(plan.estimatedMs);
      expect(await done).toMatchObject({ outcome: "done", wasHidden: true });
      expect(drawnSegments()).toEqual(expectedSegments(plan));
    } finally {
      Reflect.deleteProperty(document, "hidden");
    }
  });

  it("draws nothing if a toolbar control is missing", async () => {
    for (const size of document.querySelectorAll(".sizes .size")) size.remove();
    const result = await drawPlan(makePlan(), {
      canvas: game.canvas,
      signal: new AbortController().signal,
      size: 10,
      now,
    });
    expect(result).toMatchObject({ outcome: "toolbar-missing", missing: ["size"], pointsDrawn: 0 });
    expect(canvasEvents()).toEqual([]);
  });

  it("a one-point stroke is a pointerdown and a pointerup: the game draws a dot", async () => {
    const dot: Point = { x: 400, y: 300 };
    const plan: DrawPlan = {
      strokes: [[dot]],
      gapMs: [[]],
      pauseMs: [30],
      estimatedMs: 530,
      epsilon: 0,
      droppedStrokes: 0,
    };
    const { done } = draw(plan);
    expect((await done).outcome).toBe("done");
    expect(canvasEvents().map((e) => e.type)).toEqual(["pointerdown", "pointerup"]);
    expect(drawnSegments()).toEqual([{ stroke: 0, from: dot, to: dot }]);
  });
});
