import { describe, expect, it } from "vitest";
import { flattenPath, type Pt } from "./svg-path";

const xy = (points: Pt[]) => points.map((p) => [round(p.x), round(p.y)]);
const round = (n: number) => Math.round(n * 1000) / 1000;

describe("flattenPath: lines", () => {
  it("reads absolute and relative M, L, H, V", () => {
    expect(flattenPath("M1 2L3 4H6V8", 1).map((l) => xy(l.points))).toEqual([
      [
        [1, 2],
        [3, 4],
        [6, 4],
        [6, 8],
      ],
    ]);
    expect(flattenPath("m1 2l2 2h3v4", 1).map((l) => xy(l.points))).toEqual([
      [
        [1, 2],
        [3, 4],
        [6, 4],
        [6, 8],
      ],
    ]);
  });

  it("treats extra pairs after M as L, relative after m", () => {
    expect(xy(flattenPath("M0 0 10 0 10 10", 1)[0]!.points)).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    expect(xy(flattenPath("m5 5 1 0 0 1", 1)[0]!.points)).toEqual([
      [5, 5],
      [6, 5],
      [6, 6],
    ]);
  });

  it("starts a new polyline at each M, so a dot is its own one", () => {
    const lines = flattenPath("M0 0h4M12 8h.01", 1);
    expect(lines.map((l) => xy(l.points))).toEqual([
      [
        [0, 0],
        [4, 0],
      ],
      [
        [12, 8],
        [12.01, 8],
      ],
    ]);
  });

  it("closes with Z back to the start, and restarts there without an M", () => {
    const lines = flattenPath("M0 0h4v4zl-2 2", 1);
    expect(lines[0]).toEqual({
      closed: true,
      points: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
        { x: 0, y: 0 },
      ],
    });
    expect(xy(lines[1]!.points)).toEqual([
      [0, 0],
      [-2, 2],
    ]);
  });

  it("parses packed numbers: 1.5.5, -1-2, exponents, commas", () => {
    expect(xy(flattenPath("M1.5.5L-1-2,3e1 4E-1", 1)[0]!.points)).toEqual([
      [1.5, 0.5],
      [-1, -2],
      [30, 0.4],
    ]);
  });

  it("returns nothing for empty data and throws on junk", () => {
    expect(flattenPath("", 1)).toEqual([]);
    expect(flattenPath("  ", 1)).toEqual([]);
    expect(() => flattenPath("X1 2", 1)).toThrow(SyntaxError);
    expect(() => flattenPath("M1 2 L", 1)).toThrow(SyntaxError);
    expect(() => flattenPath("M0 0", 0)).toThrow(RangeError);
  });

  it("refuses numbers too large to be finite (T8.8)", () => {
    expect(() => flattenPath("M0 0L1e999 0", 1)).toThrow(/out of range/);
    expect(flattenPath("M0 0L1e3 0", 1)[0]!.points.at(-1)).toEqual({ x: 1000, y: 0 });
  });
});

describe("flattenPath: curves", () => {
  it("cubic: ends on the endpoint and passes the curve's midpoint", () => {
    // B(0.5) of (0,0) (0,10) (10,10) (10,0) is (5, 7.5).
    const [line] = flattenPath("M0 0C0 10 10 10 10 0", 1);
    const points = line!.points;
    expect(points.at(-1)).toEqual({ x: 10, y: 0 });
    expect(points.some((p) => Math.abs(p.x - 5) < 1e-9 && Math.abs(p.y - 7.5) < 1e-9)).toBe(true);
    // Control polygon 30 long, step 1 → 30 segments.
    expect(points).toHaveLength(31);
  });

  it("S reflects the previous control point; without one it uses the current point", () => {
    const smooth = flattenPath("M0 0C0 10 10 10 10 0S20 -10 20 0", 0.5)[0]!.points;
    const explicit = flattenPath("M0 0C0 10 10 10 10 0C10 -10 20 -10 20 0", 0.5)[0]!.points;
    expect(xy(smooth)).toEqual(xy(explicit));
    const alone = flattenPath("M0 0S10 10 10 0", 0.5)[0]!.points;
    expect(xy(alone)).toEqual(xy(flattenPath("M0 0C0 0 10 10 10 0", 0.5)[0]!.points));
  });

  it("Q and T, absolute and relative", () => {
    // Control polygons 22.36 long; step 2.3 → 10 segments each, so t = 0.5 is sampled.
    const q = flattenPath("M0 0Q5 10 10 0T20 0", 2.3)[0]!.points;
    const rel = flattenPath("m0 0q5 10 10 0t10 0", 2.3)[0]!.points;
    expect(xy(q)).toEqual(xy(rel));
    // Q's midpoint: (5, 5); T reflects (5,10) about (10,0) → (15,-10), midpoint (15, -5).
    expect(q.some((p) => round(p.x) === 5 && round(p.y) === 5)).toBe(true);
    expect(q.some((p) => round(p.x) === 15 && round(p.y) === -5)).toBe(true);
  });

  it("arc: a semicircle stays on its circle and ends exactly on the endpoint", () => {
    const points = flattenPath("M0 10A10 10 0 0 1 20 10", 0.5)[0]!.points;
    expect(points.at(-1)).toEqual({ x: 20, y: 10 });
    for (const p of points) expect(Math.hypot(p.x - 10, p.y - 10)).toBeCloseTo(10, 9);
    // sweep 1 goes through the top in SVG's y-down coordinates (63 segments: near y = 0).
    expect(Math.min(...points.map((p) => p.y))).toBeLessThan(0.01);
    expect(Math.max(...points.map((p) => p.y))).toBe(10);
  });

  it("arc: packed flags (a1 1 0 012 2), and the large-arc flag picks the long way", () => {
    const packed = flattenPath("M0 0a1 1 0 012 2", 0.1)[0]!.points;
    const spaced = flattenPath("M0 0a1 1 0 0 1 2 2", 0.1)[0]!.points;
    expect(xy(packed)).toEqual(xy(spaced));
    const small = flattenPath("M0 0A10 10 0 0 1 10 10", 0.5)[0]!.points;
    const large = flattenPath("M0 0A10 10 0 1 1 10 10", 0.5)[0]!.points;
    expect(large.length).toBeGreaterThan(small.length * 2);
  });

  it("arc: the sweep flag picks the side, the long way and the short (T8.8)", () => {
    // From (0,0) to (10,0) with radius 10: the centers are 8.66 from the chord, so the long way
    // reaches 18.66 from it and the short way 1.34. Sweep 1 goes up (y < 0), sweep 0 down.
    const extent = (d: string) => {
      const ys = flattenPath(d, 0.5)[0]!.points.map((p) => p.y);
      const hundredths = (v: number) => Math.round(v * 100) / 100 + 0; // + 0 turns -0 into 0
      return [hundredths(Math.min(...ys)), hundredths(Math.max(...ys))];
    };
    expect(extent("M0 0A10 10 0 1 0 10 0")).toEqual([0, 18.66]);
    expect(extent("M0 0A10 10 0 1 1 10 0")).toEqual([-18.66, 0]);
    expect(extent("M0 0A10 10 0 0 0 10 0")).toEqual([0, 1.34]);
    expect(extent("M0 0A10 10 0 0 1 10 0")).toEqual([-1.34, 0]);
  });

  it("arc: radii too small are scaled up; zero radius is a line; same point is nothing", () => {
    const points = flattenPath("M0 0A1 1 0 0 1 20 0", 0.5)[0]!.points;
    for (const p of points) expect(Math.hypot(p.x - 10, p.y)).toBeCloseTo(10, 9);
    expect(xy(flattenPath("M0 0A0 5 0 0 1 20 0", 0.5)[0]!.points)).toEqual([
      [0, 0],
      [20, 0],
    ]);
    expect(xy(flattenPath("M3 3A5 5 0 0 1 3 3", 0.5)[0]!.points)).toEqual([[3, 3]]);
  });
});
