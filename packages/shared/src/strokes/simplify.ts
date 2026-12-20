// Ramer–Douglas–Peucker simplification (docs/specs/03-drawing-engine.md §3).
import type { Point } from "../drawing";

/**
 * Keeps the first and last point, and recursively any point farther than `epsilon` px from the
 * segment between the points kept around it. Distance is to the segment, not the infinite line,
 * so closed loops and strokes that double back simplify correctly, and every dropped point is
 * within `epsilon` of the result. Strokes of 0–2 points are returned as they are.
 */
export function rdpSimplify(points: readonly Point[], epsilon: number): Point[] {
  if (points.length <= 2) return [...points];
  const keep = points.map((_, i) => i === 0 || i === points.length - 1);
  // An explicit stack instead of recursion: no call-depth limit on long strokes.
  const ranges: [number, number][] = [[0, points.length - 1]];
  for (let range = ranges.pop(); range !== undefined; range = ranges.pop()) {
    const [start, end] = range;
    const a = points[start];
    const b = points[end];
    if (a === undefined || b === undefined) continue;
    let farthest = -1;
    let farthestDistance = -1;
    for (let i = start + 1; i < end; i++) {
      const p = points[i];
      if (p === undefined) continue;
      const distance = distanceToSegment(p, a, b);
      if (distance > farthestDistance) {
        farthest = i;
        farthestDistance = distance;
      }
    }
    if (farthest !== -1 && farthestDistance > epsilon) {
      keep[farthest] = true;
      ranges.push([start, farthest], [farthest, end]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Distance from `p` to the segment a–b (to `a` itself when a and b coincide). */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
