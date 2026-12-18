import { describe, expect, it } from "vitest";
import {
  categoryStats,
  pickTop,
  quantile,
  scoreCandidates,
  scoreDrawing,
  type CategoryStats,
} from "./score";

describe("quantile (linear interpolation between closest ranks)", () => {
  it("matches numpy's default", () => {
    const sorted = [1, 2, 3, 4];
    expect(quantile(sorted, 0.25)).toBe(1.75);
    expect(quantile(sorted, 0.5)).toBe(2.5); // even count: mean of the two middle values
    expect(quantile(sorted, 0.75)).toBe(3.25);
    expect(quantile([7], 0.5)).toBe(7);
    expect(quantile([1, 9], 1)).toBe(9);
  });

  it("rejects an empty list", () => {
    expect(() => quantile([], 0.5)).toThrow(RangeError);
  });
});

describe("categoryStats", () => {
  it("computes the median and IQR of strokes and points", () => {
    const stats = categoryStats([
      { strokes: 2, points: 10 },
      { strokes: 4, points: 20 },
      { strokes: 6, points: 30 },
      { strokes: 8, points: 40 },
      { strokes: 10, points: 50 },
    ]);
    expect(stats).toEqual({ strokes: { median: 6, iqr: 4 }, points: { median: 30, iqr: 20 } });
  });

  it("floors the IQR at 1 so identical counts can't divide by zero", () => {
    const same = categoryStats([
      { strokes: 5, points: 40 },
      { strokes: 5, points: 40 },
      { strokes: 5, points: 41 },
    ]);
    expect(same.strokes).toEqual({ median: 5, iqr: 1 }); // IQR 0 -> 1
    expect(same.points).toEqual({ median: 40, iqr: 1 }); // IQR 0.5 -> 1
    expect(scoreDrawing({ strokes: 5, points: 40 }, same)).toBe(1);
  });
});

describe("scoreDrawing (spec 04 §2 step 4)", () => {
  const stats: CategoryStats = { strokes: { median: 8, iqr: 4 }, points: { median: 60, iqr: 20 } };

  it("is 1 at both medians", () => {
    expect(scoreDrawing({ strokes: 8, points: 60 }, stats)).toBe(1);
  });

  it("is 1 minus the mean distance in IQRs", () => {
    expect(scoreDrawing({ strokes: 10, points: 60 }, stats)).toBe(0.75); // 0.5 IQR, 0 IQR
    expect(scoreDrawing({ strokes: 6, points: 70 }, stats)).toBe(0.5); // 0.5 IQR, 0.5 IQR
  });

  it("is symmetric around the medians", () => {
    expect(scoreDrawing({ strokes: 6, points: 50 }, stats)).toBe(
      scoreDrawing({ strokes: 10, points: 70 }, stats),
    );
  });

  it("clamps to 0 once a drawing is on average one IQR or more away", () => {
    expect(scoreDrawing({ strokes: 12, points: 80 }, stats)).toBe(0); // exactly 1 IQR away
    expect(scoreDrawing({ strokes: 25, points: 400 }, stats)).toBe(0);
  });
});

describe("scoreCandidates", () => {
  it("scores every candidate against the set's own stats", () => {
    const { stats, scored } = scoreCandidates([
      { id: "a", size: { strokes: 4, points: 20 } },
      { id: "b", size: { strokes: 6, points: 30 } },
      { id: "c", size: { strokes: 8, points: 40 } },
    ]);
    expect(stats?.strokes.median).toBe(6);
    expect(scored.map((c) => [c.id, c.score])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 0],
    ]);
  });

  it("returns no stats for no candidates", () => {
    expect(scoreCandidates([])).toEqual({ stats: null, scored: [] });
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
