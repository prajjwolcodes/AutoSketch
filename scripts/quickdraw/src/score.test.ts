import { describe, expect, it } from "vitest";
import { pickTop, scoreDrawing } from "./score";

describe("scoreDrawing (spec 04 §2 step 3)", () => {
  it("is 1 at the middle of both preferred ranges", () => {
    expect(scoreDrawing({ strokes: 8, points: 120 })).toBe(1);
  });

  it("is 0 at the edges of both preferred ranges", () => {
    expect(scoreDrawing({ strokes: 4, points: 40 })).toBe(0);
    expect(scoreDrawing({ strokes: 12, points: 200 })).toBe(0);
  });

  it("is symmetric around the middle and drops with distance", () => {
    expect(scoreDrawing({ strokes: 6, points: 120 })).toBe(
      scoreDrawing({ strokes: 10, points: 120 }),
    );
    expect(scoreDrawing({ strokes: 8, points: 80 })).toBe(
      scoreDrawing({ strokes: 8, points: 160 }),
    );
    const scores = [8, 10, 12, 16, 25].map((strokes) => scoreDrawing({ strokes, points: 120 }));
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("goes negative outside the preferred ranges", () => {
    expect(scoreDrawing({ strokes: 2, points: 15 })).toBeCloseTo(-0.40625, 10);
    expect(scoreDrawing({ strokes: 25, points: 400 })).toBeCloseTo(-2.875, 10);
  });
});

describe("pickTop", () => {
  it("returns the best n, keeping input order for equal scores", () => {
    const items = [
      { id: "a", score: 0.2 },
      { id: "b", score: 0.9 },
      { id: "c", score: 0.5 },
      { id: "d", score: 0.9 },
    ];
    expect(pickTop(items, 3).map((i) => i.id)).toEqual(["b", "d", "c"]);
    expect(pickTop(items, 10)).toHaveLength(4);
    expect(items.map((i) => i.id)).toEqual(["a", "b", "c", "d"]); // input untouched
  });
});
