import type { Stroke } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { measure, passesFilter } from "./filter";

const stroke = (points: number): Stroke => [Array(points).fill(1), Array(points).fill(2)];

describe("measure", () => {
  it("counts strokes and total points", () => {
    expect(measure([stroke(3), stroke(5)])).toEqual({ strokes: 2, points: 8 });
    expect(measure([])).toEqual({ strokes: 0, points: 0 });
  });
});

describe("passesFilter (spec 04 §2 step 2)", () => {
  it("keeps recognized drawings inside the limits, bounds included", () => {
    expect(passesFilter(true, { strokes: 2, points: 15 })).toBe(true);
    expect(passesFilter(true, { strokes: 25, points: 400 })).toBe(true);
    expect(passesFilter(true, { strokes: 8, points: 120 })).toBe(true);
  });

  it("rejects unrecognized drawings", () => {
    expect(passesFilter(false, { strokes: 8, points: 120 })).toBe(false);
  });

  it("rejects stroke and point counts outside the limits", () => {
    expect(passesFilter(true, { strokes: 1, points: 120 })).toBe(false);
    expect(passesFilter(true, { strokes: 26, points: 120 })).toBe(false);
    expect(passesFilter(true, { strokes: 8, points: 14 })).toBe(false);
    expect(passesFilter(true, { strokes: 8, points: 401 })).toBe(false);
  });
});
