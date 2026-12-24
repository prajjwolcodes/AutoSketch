// Timing a drawing to fit the turn (docs/specs/03-drawing-engine.md §3).
import type { Point } from "../drawing";
import type { Speed } from "../messages";
import { rdpSimplify } from "./simplify";

/** Never send two pointermoves closer than this: the game drops moves < 1000/90 ms apart (spec 02 §4). */
export const MIN_MOVE_GAP_MS = 13;
/** Share of the time left that a drawing may use (FR16). */
export const DEFAULT_BUDGET_RATIO = 0.6;
/** Time before the first pointerdown counted against the budget: toolbar selection, timer slack. */
export const DEFAULT_OVERHEAD_MS = 500;
/** RDP tolerances in px, tried in order when the drawing doesn't fit. */
export const RDP_EPSILONS = [1, 2, 4, 8] as const;

/** Ranges in ms, inclusive, for the wait before each move and the pause after each stroke. */
export const SPEED_TIMING = {
  fast: { gapMs: [13, 13], pauseMs: [30, 30] },
  natural: { gapMs: [20, 30], pauseMs: [120, 300] },
} as const satisfies Record<
  Speed,
  { gapMs: readonly [number, number]; pauseMs: readonly [number, number] }
>;

/** The wait for choosing another colour, tool or size, in ms, inclusive (spec 11 §7). */
export const CHANGE_MS = {
  fast: [30, 30],
  natural: [200, 400],
} as const satisfies Record<Speed, readonly [number, number]>;

export type ScheduleOptions = {
  /** Seconds left in the turn, from the clock. Not finite, or below 0, counts as 0. */
  secondsLeft: number;
  speed: Speed;
  /** Default `DEFAULT_BUDGET_RATIO` (0.6). */
  budgetRatio?: number;
  /** Default `DEFAULT_OVERHEAD_MS` (500). Add the start delay if planning before waiting for it. */
  overheadMs?: number;
  /** Uniform source in [0, 1) for the natural speed's jitter. Default `Math.random`. */
  random?: () => number;
  /**
   * One per stroke, for a rich drawing (spec 11 §7). 0 is the subject, 1 its fills. From 2 up is what
   * surrounds it: left out before anything is simplified, the highest number first, all the strokes
   * of a number together.
   */
  priorities?: readonly number[];
  /** One per stroke: whether another colour, tool or size is chosen for it (`CHANGE_MS`). */
  changes?: readonly boolean[];
};

export type DrawPlan = {
  /** The strokes to draw, in order, in canvas pixels. */
  strokes: Point[][];
  /** Per stroke, the wait before each pointermove: `strokes[i].length - 1` entries, each ≥ 13 ms. */
  gapMs: number[][];
  /** Per stroke, the wait after its pointerup, with the wait for choosing its colour if it had one. */
  pauseMs: number[];
  /** `overheadMs` + every gap + every pause; 0 for an empty plan. */
  estimatedMs: number;
  /** The RDP epsilon applied, in px; 0 if the drawing fit as it was. */
  epsilon: number;
  /** How many strokes were left out so the plan fits. */
  droppedStrokes: number;
  /** With `priorities`: which of the strokes given these are, by their place. */
  kept?: number[];
};

/**
 * Times the fitted strokes and makes them fit `secondsLeft × budgetRatio`: as they are if they fit;
 * else simplified with RDP at 1, 2, 4, then 8 px, whichever fits first; else, at 8 px, without the
 * shortest strokes (by length in px) until the rest fits. An empty plan if nothing fits.
 *
 * With `priorities`, what surrounds the subject goes before any of that. A fill is one press, so
 * among the subject's strokes the fills are the shortest and go first.
 */
export function planSchedule(
  strokes: readonly (readonly Point[])[],
  options: ScheduleOptions,
): DrawPlan {
  const {
    speed,
    budgetRatio = DEFAULT_BUDGET_RATIO,
    overheadMs = DEFAULT_OVERHEAD_MS,
    random = Math.random,
  } = options;
  const secondsLeft = Number.isFinite(options.secondsLeft) ? Math.max(0, options.secondsLeft) : 0;
  const budgetMs = secondsLeft * 1000 * budgetRatio;
  const { priorities, changes } = options;
  let kept = strokes.flatMap((stroke, i) => (stroke.length > 0 ? [i] : []));
  const time = (epsilon: number) => {
    const input = kept.map((i) => {
      const stroke = strokes[i] ?? [];
      return epsilon === 0 ? [...stroke] : rdpSimplify(stroke, epsilon);
    });
    const plan = timePlan(input, epsilon, speed, overheadMs, random);
    if (changes !== undefined) {
      plan.pauseMs = plan.pauseMs.map((pause, n) =>
        changes[kept[n] ?? -1] === true ? pause + pick(CHANGE_MS[speed], random) : pause,
      );
      plan.estimatedMs = estimate(plan.gapMs, plan.pauseMs, overheadMs);
    }
    plan.droppedStrokes = dropped;
    return priorities === undefined ? plan : { ...plan, kept };
  };

  let dropped = 0;
  let plan = time(0);
  if (plan.estimatedMs <= budgetMs) return plan;
  if (priorities !== undefined) {
    const priorityOf = (i: number) => priorities[i] ?? 0;
    const surroundings = [...new Set(kept.map(priorityOf))].filter((priority) => priority >= 2);
    for (const highest of surroundings.sort((a, b) => b - a)) {
      const rest = kept.filter((i) => priorityOf(i) < highest);
      dropped += kept.length - rest.length;
      kept = rest;
      plan = time(0);
      if (plan.estimatedMs <= budgetMs) return plan;
    }
  }
  for (const epsilon of RDP_EPSILONS) {
    plan = time(epsilon);
    if (plan.estimatedMs <= budgetMs) return plan;
  }
  return dropShortest(plan, budgetMs, overheadMs);
}

function timePlan(
  strokes: Point[][],
  epsilon: number,
  speed: Speed,
  overheadMs: number,
  random: () => number,
): DrawPlan {
  const timing = SPEED_TIMING[speed];
  const gapMs = strokes.map((stroke) =>
    stroke.slice(1).map(() => Math.max(MIN_MOVE_GAP_MS, pick(timing.gapMs, random))),
  );
  const pauseMs = strokes.map(() => pick(timing.pauseMs, random));
  return {
    strokes,
    gapMs,
    pauseMs,
    estimatedMs: estimate(gapMs, pauseMs, overheadMs),
    epsilon,
    droppedStrokes: 0,
  };
}

/** Leaves out the shortest strokes (ties: the later one first), keeping the rest and their timings. */
function dropShortest(plan: DrawPlan, budgetMs: number, overheadMs: number): DrawPlan {
  const byLength = plan.strokes
    .map((stroke, index) => ({ index, length: pathLength(stroke) }))
    .sort((a, b) => a.length - b.length || b.index - a.index);
  const dropped = new Set<number>();
  const stays = (index: number) => !dropped.has(index);
  let estimatedMs = plan.estimatedMs;
  for (const { index } of byLength) {
    if (estimatedMs <= budgetMs) break;
    dropped.add(index);
    const gapMs = plan.gapMs.filter((_, i) => stays(i));
    const pauseMs = plan.pauseMs.filter((_, i) => stays(i));
    estimatedMs = estimate(gapMs, pauseMs, overheadMs);
  }
  return {
    strokes: plan.strokes.filter((_, i) => stays(i)),
    gapMs: plan.gapMs.filter((_, i) => stays(i)),
    pauseMs: plan.pauseMs.filter((_, i) => stays(i)),
    estimatedMs,
    epsilon: plan.epsilon,
    droppedStrokes: plan.droppedStrokes + dropped.size,
    ...(plan.kept === undefined ? {} : { kept: plan.kept.filter((_, i) => stays(i)) }),
  };
}

function estimate(gapMs: number[][], pauseMs: number[], overheadMs: number): number {
  if (pauseMs.length === 0) return 0;
  return overheadMs + sum(gapMs.flat()) + sum(pauseMs);
}

/** A whole number of ms, uniform over the inclusive range. Draws no random number for a fixed value. */
function pick([min, max]: readonly [number, number], random: () => number): number {
  return min === max ? min : Math.round(min + random() * (max - min));
}

function pathLength(stroke: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < stroke.length; i++) {
    const a = stroke[i - 1];
    const b = stroke[i];
    if (a !== undefined && b !== undefined) length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return length;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
