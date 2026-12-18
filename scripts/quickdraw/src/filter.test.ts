import type { Stroke } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { measure, passesFilter, withinLimits } from "./filter";

const stroke = (points: number): Stroke => [Array(points).fill(1), Array(points).fill(2)];

describe("measure", () => {
  it("counts strokes and total points", () => {
    expect(measure([stroke(3), stroke(5)])).toEqual({ strokes: 2, points: 8 });
    expect(measure([])).toEqual({ strokes: 0, points: 0 });
  });
});

describe("withinLimits (spec 04 §2 step 2: 1–25 strokes, 2–400 points)", () => {
  it("keeps sizes inside the limits, bounds included", () => {
    expect(withinLimits({ strokes: 1, points: 2 })).toBe(true); // a one-stroke drawing
    expect(withinLimits({ strokes: 25, points: 400 })).toBe(true);
    expect(withinLimits({ strokes: 8, points: 120 })).toBe(true);
  });

  it("rejects stroke and point counts outside the limits", () => {
    expect(withinLimits({ strokes: 0, points: 0 })).toBe(false);
    expect(withinLimits({ strokes: 26, points: 120 })).toBe(false);
    expect(withinLimits({ strokes: 1, points: 1 })).toBe(false); // a single dot
    expect(withinLimits({ strokes: 8, points: 401 })).toBe(false);
  });
});

describe("passesFilter", () => {
  it("also requires the drawing to be recognized", () => {
    expect(passesFilter(true, { strokes: 1, points: 2 })).toBe(true);
    expect(passesFilter(false, { strokes: 8, points: 120 })).toBe(false);
    expect(passesFilter(true, { strokes: 1, points: 1 })).toBe(false);
  });
});
