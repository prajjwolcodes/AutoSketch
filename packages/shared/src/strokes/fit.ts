// Fitting a Quick, Draw! drawing to the canvas (docs/specs/03-drawing-engine.md §2, §2a).
import type { Point, Stroke } from "../drawing";

/** Space left on each side, as a share of the canvas's width and height. */
export const DEFAULT_MARGIN_RATIO = 0.12;

/**
 * Scales the drawing to fit the canvas inside the margin, keeping its aspect ratio, and centers it.
 * Returns strokes of integer canvas pixels with consecutive duplicate points removed; strokes left
 * with no points are dropped, so an empty drawing gives [].
 */
export function fitStrokes(
  drawing: { readonly strokes: readonly Stroke[] },
  canvasW: number,
  canvasH: number,
  marginRatio = DEFAULT_MARGIN_RATIO,
): Point[][] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of drawing.strokes) {
    for (const [x, y] of pairs(stroke)) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (minX === Infinity) return [];

  // A zero width or height counts as 1, so a dot or a straight line can still be scaled.
  const boxW = maxX - minX || 1;
  const boxH = maxY - minY || 1;
  const scale = Math.min(
    (canvasW * (1 - 2 * marginRatio)) / boxW,
    (canvasH * (1 - 2 * marginRatio)) / boxH,
  );
  // Center the box's midpoint. (minX + boxW / 2 would put a dot or a line off center, because of
  // the zero-counts-as-1 rule above.)
  const offsetX = canvasW / 2 - ((minX + maxX) / 2) * scale;
  const offsetY = canvasH / 2 - ((minY + maxY) / 2) * scale;

  const fitted: Point[][] = [];
  for (const stroke of drawing.strokes) {
    const points: Point[] = [];
    for (const [x, y] of pairs(stroke)) {
      const point = {
        x: clamp(Math.round(x * scale + offsetX), 0, canvasW - 1),
        y: clamp(Math.round(y * scale + offsetY), 0, canvasH - 1),
      };
      const last = points.at(-1);
      if (last === undefined || last.x !== point.x || last.y !== point.y) points.push(point);
    }
    if (points.length > 0) fitted.push(points);
  }
  return fitted;
}

/**
 * Two drawings side by side (spec 03 §2a, for Combination turns): `left` fitted to the left half of
 * the canvas and `right` to the right half, each scaled on its own with the usual margin. Returns
 * the left drawing's strokes, then the right's, in canvas pixels. With an odd width the right half
 * is the wider one by a pixel.
 */
export function fitSideBySide(
  left: { readonly strokes: readonly Stroke[] },
  right: { readonly strokes: readonly Stroke[] },
  canvasW: number,
  canvasH: number,
  marginRatio = DEFAULT_MARGIN_RATIO,
): Point[][] {
  const half = Math.floor(canvasW / 2);
  // fitStrokes clamps to its own canvas, so each drawing stays inside its half.
  const leftStrokes = fitStrokes(left, half, canvasH, marginRatio);
  const rightStrokes = fitStrokes(right, canvasW - half, canvasH, marginRatio).map((stroke) =>
    stroke.map(({ x, y }) => ({ x: x + half, y })),
  );
  return [...leftStrokes, ...rightStrokes];
}

/** The stroke's [x, y] pairs; if the arrays differ in length, the extra values are ignored. */
function* pairs([xs, ys]: Stroke): Generator<[number, number]> {
  const length = Math.min(xs.length, ys.length);
  for (let i = 0; i < length; i++) {
    const x = xs[i];
    const y = ys[i];
    if (x !== undefined && y !== undefined) yield [x, y];
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
