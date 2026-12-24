// Small solid spots that become dots (spec 09 §4, step 7).
import { describe, expect, it } from "vitest";
import type { Point } from "../drawing";
import { findDots } from "./dots";
import type { DetailLevel } from "./levels";

const SIDE = 100;
const LEVEL: DetailLevel = {
  side: SIDE,
  start: 5,
  goOn: 2,
  shortest: 0.05,
  maxLines: 50,
  maxDots: 3,
  gap: 0.02,
};
type Spot = { x: number; y: number; width: number; height: number; strength?: number };

/** `findDots` on an image with these filled rectangles, 20 strong unless they say otherwise. */
function dotsOf(spots: Spot[], lines: Point[][] = []): Point[][] {
  const mask = new Uint8Array(SIDE * SIDE);
  const strength = new Float32Array(SIDE * SIDE);
  for (const { x, y, width, height, strength: value = 20 } of spots) {
    for (let row = y; row < y + height; row++) {
      for (let column = x; column < x + width; column++) {
        mask[row * SIDE + column] = 1;
        strength[row * SIDE + column] = value;
      }
    }
  }
  return findDots(mask, strength, SIDE, SIDE, lines, LEVEL);
}
const middle = (dot: Point[]) => {
  const [xs, ys] = [dot.map(({ x }) => x), dot.map(({ y }) => y)];
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
};

describe("findDots", () => {
  it("a tiny spot becomes a dot in its middle", () => {
    const [dot, ...others] = dotsOf([{ x: 40, y: 60, width: 3, height: 3 }]);
    expect(others).toEqual([]);
    expect(dot).toHaveLength(2);
    expect(middle(dot!)).toEqual({ x: 41, y: 61 });
  });

  it("a larger one becomes a closed ellipse, inside it by the brush's width", () => {
    const [dot] = dotsOf([{ x: 40, y: 60, width: 9, height: 7 }]);
    expect(dot).toHaveLength(9);
    expect(middle(dot!)).toEqual({ x: 44, y: 63 });
    const xs = dot!.map(({ x }) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(5, 5); // 8 − 2 × 1.5
    expect(dot![0]!.x).toBeCloseTo(dot!.at(-1)!.x, 5);
    expect(dot![0]!.y).toBeCloseTo(dot!.at(-1)!.y, 5);
  });

  it("6 pixels at least, and at most a square of 9% of the side", () => {
    expect(dotsOf([{ x: 10, y: 10, width: 5, height: 1 }])).toEqual([]);
    expect(dotsOf([{ x: 10, y: 10, width: 6, height: 1 }])).toHaveLength(1);
    expect(dotsOf([{ x: 10, y: 10, width: 9, height: 9 }])).toHaveLength(1);
    expect(dotsOf([{ x: 10, y: 10, width: 10, height: 9 }])).toEqual([]);
  });

  it("solid ones only: on average twice as dark as where a line may start", () => {
    const spot = { x: 10, y: 10, width: 4, height: 4 };
    expect(dotsOf([{ ...spot, strength: 10 }])).toHaveLength(1);
    expect(dotsOf([{ ...spot, strength: 9.9 }])).toEqual([]);
  });

  it("not where a line runs through it, or within 2 px of it", () => {
    const spot = { x: 40, y: 40, width: 4, height: 4 }; // to (43, 43)
    const line = (x: number) => [Array.from({ length: 9 }, (_, i) => ({ x, y: 38 + i }))];
    expect(dotsOf([spot], line(41))).toEqual([]);
    expect(dotsOf([spot], line(45.4))).toEqual([]);
    expect(dotsOf([spot], line(46))).toHaveLength(1);
  });

  it("a line at the image's edge doesn't count on the other side of it", () => {
    const spot = { x: 0, y: 41, width: 4, height: 4 };
    const line = [Array.from({ length: 9 }, (_, i) => ({ x: 99, y: 38 + i }))];
    expect(dotsOf([spot], line)).toHaveLength(1);
  });

  it("at most the level's number, the darkest and largest first", () => {
    const spots = [3, 6, 4, 5].map((size, i) => ({
      x: 20 * i + 2,
      y: 10,
      width: size,
      height: size,
    }));
    const dots = dotsOf([...spots, { x: 50, y: 50, width: 3, height: 3, strength: 90 }]);
    // 90 × 9 = 810, 20 × 36 = 720, 20 × 25 = 500; the others 320 and 180.
    expect(dots.map((dot) => Math.round(middle(dot).x))).toEqual([51, 25, 64]);
  });

  it("two spots that touch at a corner are one", () => {
    const dots = dotsOf([
      { x: 10, y: 10, width: 3, height: 3 },
      { x: 13, y: 13, width: 3, height: 3 },
    ]);
    expect(dots).toHaveLength(1);
  });
});
