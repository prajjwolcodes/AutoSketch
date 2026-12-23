// How different two drawings look, and the order "Draw another" goes through an icon word's
// drawings (docs/specs/03-drawing-engine.md §7).
import type { BucketIcon } from "../data";
import type { Point, Stroke } from "../drawing";

/** Below this distance, in units of the 255 box, two drawings count as the same picture. */
export const ALIKE_DISTANCE = 11;
/** Sample points along the strokes are at most this far apart. */
const SAMPLE_STEP = 6;

/**
 * How different two drawings look: for each point along one, the distance to the nearest point of
 * the other, averaged; the larger of the two directions, so a part only one of them has counts.
 * Both are centered first, as `fitStrokes` centers them on the canvas. 0 for the same drawing;
 * infinite if only one of them has any points.
 */
export function drawingDistance(a: readonly Stroke[], b: readonly Stroke[]): number {
  return distanceBetween(samplePoints(a), samplePoints(b));
}

/**
 * The items' drawings in the order to show them: the first, then each time the one least like all
 * those before it (ties: the earlier item), until what is left looks like one already shown.
 */
export function orderByDifference<T>(
  items: readonly T[],
  strokesOf: (item: T) => readonly Stroke[],
): T[] {
  const samples = items.map((item) => samplePoints(strokesOf(item)));
  const order = differenceOrder(items.length, (i, j) =>
    distanceBetween(samples[i] ?? [], samples[j] ?? []),
  );
  return order.map((i) => items[i] as T);
}

/**
 * An icon word's pictures in the order they are drawn: the icons of all its keys (one list per key,
 * in `WordMatch.keys`' order) through `orderByDifference`. An icon under two of the keys comes
 * once, like any near-copy.
 */
export function wordIcons(lists: readonly (readonly BucketIcon[])[]): BucketIcon[] {
  return orderByDifference(lists.flat(), ({ strokes }) => strokes);
}

/** `orderByDifference` on indexes 0 to `count − 1`, given the distance between any two. */
export function differenceOrder(
  count: number,
  distance: (i: number, j: number) => number,
): number[] {
  const order: number[] = [];
  /** Not shown yet → the smallest distance to anything shown. */
  const left = new Map<number, number>();
  for (let i = 1; i < count; i++) left.set(i, Infinity);
  for (let shown = count > 0 ? 0 : -1; shown !== -1;) {
    order.push(shown);
    left.delete(shown);
    let next = -1;
    let farthest = -Infinity;
    for (const [i, before] of left) {
      const nearest = Math.min(before, distance(shown, i));
      left.set(i, nearest);
      if (nearest >= ALIKE_DISTANCE && nearest > farthest) {
        next = i;
        farthest = nearest;
      }
    }
    shown = next;
  }
  return order;
}

/** Points along the strokes, from the middle of the drawing's bounding box. */
function samplePoints(strokes: readonly Stroke[]): Point[] {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const samples: Point[] = [];
  for (const [xs, ys] of strokes) {
    let previous: Point | null = null;
    for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
      const point = { x: xs[i] as number, y: ys[i] as number };
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
      if (previous !== null) {
        const [dx, dy] = [point.x - previous.x, point.y - previous.y];
        const steps = Math.ceil(Math.hypot(dx, dy) / SAMPLE_STEP);
        for (let k = 1; k < steps; k++) {
          samples.push({
            x: previous.x + (dx * k) / steps,
            y: previous.y + (dy * k) / steps,
          });
        }
      }
      samples.push(point);
      previous = point;
    }
  }
  const [midX, midY] = [(minX + maxX) / 2, (minY + maxY) / 2];
  return samples.map(({ x, y }) => ({ x: x - midX, y: y - midY }));
}

function distanceBetween(a: readonly Point[], b: readonly Point[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  return Math.max(meanNearest(a, b), meanNearest(b, a));
}

/** The mean distance from `from`'s points to the nearest of `to`'s. */
function meanNearest(from: readonly Point[], to: readonly Point[]): number {
  let sum = 0;
  for (const p of from) {
    let nearest = Infinity;
    for (const q of to) nearest = Math.min(nearest, (p.x - q.x) ** 2 + (p.y - q.y) ** 2);
    sum += Math.sqrt(nearest);
  }
  return from.length === 0 ? Infinity : sum / from.length;
}
