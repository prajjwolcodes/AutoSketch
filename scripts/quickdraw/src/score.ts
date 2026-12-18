import type { DrawingSize } from "./filter";

/** Spec 04 §2 step 3: preferred stroke and point ranges. */
export const PREFERRED = {
  strokes: [4, 12],
  points: [40, 200],
} as const satisfies Record<string, readonly [number, number]>;

/**
 * Spec 04 §2 step 3: 1 at the middle of both preferred ranges (8 strokes, 120 points), 0 when both
 * sit at an edge of their range, negative beyond. Strokes and points weigh the same.
 */
export function scoreDrawing({ strokes, points }: DrawingSize): number {
  return 1 - (distance(strokes, PREFERRED.strokes) + distance(points, PREFERRED.points)) / 2;
}

/** 0 at the middle of the range, 1 at either end, growing linearly past the ends. */
function distance(value: number, [low, high]: readonly [number, number]): number {
  const middle = (low + high) / 2;
  const halfWidth = (high - low) / 2;
  return Math.abs(value - middle) / halfWidth;
}

/** The `n` highest scores, best first; equal scores keep their input (file) order. */
export function pickTop<T extends { score: number }>(items: readonly T[], n: number): T[] {
  return [...items].sort((a, b) => b.score - a.score).slice(0, n);
}
