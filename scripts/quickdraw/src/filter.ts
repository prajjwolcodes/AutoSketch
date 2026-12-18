import type { Stroke } from "@autosketch/shared";

export type DrawingSize = { strokes: number; points: number };

/** Spec 04 §2 step 2 limits, inclusive. */
export const FILTER = { minStrokes: 1, maxStrokes: 25, minPoints: 2, maxPoints: 400 } as const;

export function measure(drawing: Stroke[]): DrawingSize {
  let points = 0;
  for (const [xs] of drawing) points += xs.length;
  return { strokes: drawing.length, points };
}

/** Spec 04 §2 step 2 size limits: 1–25 strokes, 2–400 total points. */
export function withinLimits({ strokes, points }: DrawingSize): boolean {
  return (
    strokes >= FILTER.minStrokes &&
    strokes <= FILTER.maxStrokes &&
    points >= FILTER.minPoints &&
    points <= FILTER.maxPoints
  );
}

/** Spec 04 §2 step 2: recognized and within the size limits. */
export function passesFilter(recognized: boolean, size: DrawingSize): boolean {
  return recognized && withinLimits(size);
}
