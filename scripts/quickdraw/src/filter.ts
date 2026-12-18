import type { Stroke } from "@autosketch/shared";

export type DrawingSize = { strokes: number; points: number };

/** Spec 04 §2 step 2 limits, inclusive. */
export const FILTER = { minStrokes: 2, maxStrokes: 25, minPoints: 15, maxPoints: 400 } as const;

export function measure(drawing: Stroke[]): DrawingSize {
  let points = 0;
  for (const [xs] of drawing) points += xs.length;
  return { strokes: drawing.length, points };
}

/** Spec 04 §2 step 2: recognized, 2–25 strokes, 15–400 total points. */
export function passesFilter(recognized: boolean, { strokes, points }: DrawingSize): boolean {
  return (
    recognized &&
    strokes >= FILTER.minStrokes &&
    strokes <= FILTER.maxStrokes &&
    points >= FILTER.minPoints &&
    points <= FILTER.maxPoints
  );
}
