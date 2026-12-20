import { describe, expect, it } from "vitest";
import type { Point } from "../drawing";
import { seededRandom } from "./random";
import { distanceToSegment, rdpSimplify } from "./simplify";

const pts = (...xy: [number, number][]): Point[] => xy.map(([x, y]) => ({ x, y }));

/** Distance from p to the nearest segment of the polyline. */
function distanceToPolyline(p: Point, line: Point[]): number {
  if (line.length === 1) return Math.hypot(p.x - line[0]!.x, p.y - line[0]!.y);
  let best = Infinity;
  for (let i = 1; i < line.length; i++)
    best = Math.min(best, distanceToSegment(p, line[i - 1]!, line[i]!));
  return best;
}

function randomPolyline(random: () => number, length: number): Point[] {
  let x = 400;
  let y = 300;
  return Array.from({ length }, () => {
    x += Math.round((random() - 0.5) * 20);
    y += Math.round((random() - 0.5) * 20);
    return { x, y };
  });
}

describe("rdpSimplify", () => {
  it("returns strokes of 0–2 points as they are (copied)", () => {
    for (const stroke of [pts(), pts([1, 2]), pts([1, 2], [9, 9])]) {
      const result = rdpSimplify(stroke, 8);
      expect(result).toEqual(stroke);
      expect(result).not.toBe(stroke);
    }
  });

  it("reduces collinear points to the endpoints", () => {
    expect(rdpSimplify(pts([0, 0], [1, 1], [2, 2], [5, 5], [10, 10]), 1)).toEqual(
      pts([0, 0], [10, 10]),
    );
  });

  it("keeps corners", () => {
    expect(rdpSimplify(pts([0, 0], [5, 0], [10, 0], [10, 5], [10, 10]), 1)).toEqual(
      pts([0, 0], [10, 0], [10, 10]),
    );
  });

  it("keeps wiggles larger than epsilon and drops smaller ones", () => {
    const zigzag = pts([0, 0], [10, 3], [20, 0], [30, 3], [40, 0]);
    expect(rdpSimplify(zigzag, 1)).toEqual(zigzag);
    // After splitting at (10,3), the rest is within 1.99 px of the chord (10,3)→(40,0).
    expect(rdpSimplify(zigzag, 2)).toEqual(pts([0, 0], [10, 3], [40, 0]));
    expect(rdpSimplify(zigzag, 4)).toEqual(pts([0, 0], [40, 0]));
    expect(rdpSimplify(zigzag, 3)).toEqual(pts([0, 0], [40, 0])); // not farther than epsilon: dropped
  });

  it("handles a closed loop whose first and last points coincide", () => {
    const square = pts([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]);
    expect(rdpSimplify(square, 1)).toEqual(square);
    expect(rdpSimplify(square, 8)).toEqual(pts([0, 0], [10, 10], [0, 0]));
  });

  it("measures to the segment, so a stroke that doubles back keeps its far end", () => {
    // Along x to 20, then back to 10: the far point is on the line through the ends but past them.
    expect(rdpSimplify(pts([0, 0], [20, 0], [10, 0]), 1)).toEqual(pts([0, 0], [20, 0], [10, 0]));
  });

  it("property: endpoints kept, a subsequence, dropped points within epsilon, larger epsilon keeps a subset", () => {
    const random = seededRandom(2026);
    for (let run = 0; run < 300; run++) {
      const line = randomPolyline(random, 3 + Math.floor(random() * 60));
      let previous: Point[] | null = null;
      for (const epsilon of [0.5, 1, 2, 4, 8]) {
        const result = rdpSimplify(line, epsilon);
        expect(result[0]).toBe(line[0]);
        expect(result.at(-1)).toBe(line.at(-1));
        const indices = result.map((p) => line.indexOf(p));
        expect(indices).toEqual([...indices].sort((a, b) => a - b));
        for (const p of line) {
          if (!result.includes(p))
            expect(distanceToPolyline(p, result)).toBeLessThanOrEqual(epsilon);
        }
        if (previous !== null) for (const p of result) expect(previous).toContain(p);
        previous = result;
      }
    }
  });

  it("doesn't change its input", () => {
    const line = pts([0, 0], [5, 1], [10, 0]);
    const copy = JSON.parse(JSON.stringify(line)) as typeof line;
    rdpSimplify(line, 4);
    expect(line).toEqual(copy);
  });
});

describe("distanceToSegment", () => {
  it("is the perpendicular distance inside the segment, else the distance to the nearer end", () => {
    const [a, b] = pts([0, 0], [10, 0]) as [Point, Point];
    expect(distanceToSegment({ x: 5, y: 3 }, a, b)).toBe(3);
    expect(distanceToSegment({ x: 13, y: 4 }, a, b)).toBe(5);
    expect(distanceToSegment({ x: -3, y: -4 }, a, b)).toBe(5);
    expect(distanceToSegment({ x: 3, y: 4 }, a, a)).toBe(5);
  });
});
