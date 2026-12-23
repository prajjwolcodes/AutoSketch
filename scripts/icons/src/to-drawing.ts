// Polylines in an icon's coordinates → a drawing in the Quick, Draw! simplified format
// (docs/specs/08-icon-source.md §4; the format: spec 03 §1, spec 04 §1).
import { rdpSimplify, type Point, type Stroke } from "@autosketch/shared";
import type { Pt } from "./svg-path";

/**
 * The size limits of an icon's drawing, bounds inclusive. Points as for Quick, Draw! (spec 04 §2
 * step 2); more strokes, because an icon's are short and many: a chainsaw has 39. The points, not
 * the strokes, set how long the longest drawings take.
 */
export const LIMITS = { minStrokes: 1, maxStrokes: 50, minPoints: 2, maxPoints: 400 } as const;
/**
 * RDP epsilons tried in turn, in the 256 box. 2 is what Google used for the simplified dataset;
 * the larger ones only for icons that are still over the point limit at 2.
 */
export const EPSILONS = [2, 3, 4] as const;
/** The larger side of the drawing after scaling: 0..255, like the simplified dataset. */
export const BOX_MAX = 255;

export type DrawingResult =
  | { ok: true; strokes: Stroke[]; points: number; epsilon: number }
  | {
      ok: false;
      reason: "empty" | "too-many-strokes" | "too-many-points";
      strokes: number;
      points: number;
    };

/**
 * Scales the polylines so the larger side spans 0..255 with the top-left corner at 0, rounds to
 * integers, drops repeated points, then simplifies with RDP (the smallest epsilon of `EPSILONS`
 * that brings it within `LIMITS`). A polyline that rounds to one point stays as a dot. Throws
 * `SyntaxError` on a coordinate that isn't finite, so the icon is skipped as unsupported.
 */
export function toDrawing(
  polylines: readonly (readonly Pt[])[],
  {
    epsilons = EPSILONS,
    maxPoints = LIMITS.maxPoints,
  }: { epsilons?: readonly number[]; maxPoints?: number } = {},
): DrawingResult {
  const all = polylines.flat();
  if (all.length === 0) return { ok: false, reason: "empty", strokes: 0, points: 0 };
  // A loop, not Math.min(...xs): spreading a very large shape would overflow the stack (T8.8).
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of all) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new SyntaxError(`non-finite coordinate (${x}, ${y})`);
    }
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const size = Math.max(maxX - minX, maxY - minY);
  if (!(size > 0)) return { ok: false, reason: "empty", strokes: 1, points: 1 };
  const scale = BOX_MAX / size;
  const rounded: Point[][] = polylines
    .map((line) =>
      dedupe(
        line.map((p) => ({
          x: Math.round((p.x - minX) * scale),
          y: Math.round((p.y - minY) * scale),
        })),
      ),
    )
    .filter((line) => line.length > 0);

  let last: { strokes: number; points: number } = {
    strokes: rounded.length,
    points: count(rounded),
  };
  if (rounded.length > LIMITS.maxStrokes) return { ok: false, reason: "too-many-strokes", ...last };
  for (const epsilon of epsilons) {
    const simple = rounded.map((line) => rdpSimplify(line, epsilon));
    const points = count(simple);
    last = { strokes: simple.length, points };
    if (points > maxPoints) continue;
    // Not reached once size > 0 (two points end up 255 apart); kept as a guard, and
    // build-data's drawingProblem checks it again (T8.8).
    if (points < LIMITS.minPoints) return { ok: false, reason: "empty", ...last };
    return { ok: true, strokes: simple.map(toStroke), points, epsilon };
  }
  return { ok: false, reason: "too-many-points", ...last };
}

function dedupe(points: Point[]): Point[] {
  return points.filter((p, i) => {
    const prev = points[i - 1];
    return prev === undefined || prev.x !== p.x || prev.y !== p.y;
  });
}

function count(lines: readonly (readonly Point[])[]): number {
  return lines.reduce((sum, line) => sum + line.length, 0);
}

function toStroke(points: readonly Point[]): Stroke {
  return [points.map((p) => p.x), points.map((p) => p.y)];
}
