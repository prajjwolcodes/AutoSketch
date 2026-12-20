// Quick, Draw! "simplified" drawing format (docs/specs/03-drawing-engine.md §1).

/** One stroke: x and y arrays of the same length, integers 0..255. */
export type Stroke = [xs: number[], ys: number[]];

export type QDDrawing = {
  id: string;
  strokes: Stroke[];
  width: 256;
  height: 256;
};

/** A point in canvas pixels (spec 03 §2). */
export type Point = { x: number; y: number };
