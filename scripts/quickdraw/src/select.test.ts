import { afterEach, describe, expect, it, vi } from "vitest";
import { fnv1a32, mulberry32, selectDrawings } from "./select";

type Item = { id: string; size: { strokes: number; points: number }; score: number };

/** `count` items with `strokes` strokes, all scoring `score`. */
const group = (strokes: number, count: number, score = 1): Item[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `s${strokes}-${i}`,
    size: { strokes, points: 40 },
    score,
  }));

const perStrokes = (items: readonly Item[]) => {
  const counts: Record<number, number> = {};
  for (const item of items) counts[item.size.strokes] = (counts[item.size.strokes] ?? 0) + 1;
  return counts;
};

describe("fnv1a32", () => {
  it("matches the published FNV-1a test vectors", () => {
    expect(fnv1a32("")).toBe(0x811c9dc5);
    expect(fnv1a32("a")).toBe(0xe40c292c);
    expect(fnv1a32("foobar")).toBe(0xbf9cf968);
  });
});

describe("mulberry32", () => {
  it("repeats its sequence for a seed and stays in [0, 1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const values = Array.from({ length: 1000 }, () => a());
    expect(Array.from({ length: 1000 }, () => b())).toEqual(values);
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(mulberry32(43)()).not.toBe(values[0]);
  });
});

describe("selectDrawings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("takes one per stroke-count group per round, skipping groups that run out", () => {
    const items = [...group(5, 10), ...group(6, 1), ...group(7, 4)];
    for (const category of ["cat", "dog", "The Eiffel Tower"]) {
      const { chosen, method } = selectDrawings(items, category, { keep: 9 });
      expect(method).toBe("round-robin");
      expect(perStrokes(chosen)).toEqual({ 5: 4, 6: 1, 7: 4 }); // 3 + 2 + 2 + 2 picks per round
    }
  });

  it("spreads a partial last round evenly (groups differ by at most one)", () => {
    const items = [...group(5, 10), ...group(6, 10), ...group(7, 10)];
    const counts = Object.values(perStrokes(selectDrawings(items, "cat", { keep: 8 }).chosen));
    expect(counts.reduce((a, b) => a + b)).toBe(8);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  it("chooses only eligible candidates (score ≥ 0.5) when there are enough", () => {
    const items = [...group(5, 20, 0.5), ...group(6, 20, 0.49), ...group(7, 20, 0.9)];
    const { chosen, eligible } = selectDrawings(items, "cat");
    expect(eligible).toBe(40);
    expect(chosen).toHaveLength(30);
    expect(chosen.every((c) => c.score >= 0.5)).toBe(true);
  });

  it("uses round-robin when exactly `keep` are eligible", () => {
    const items = [...group(5, 2), ...group(6, 1, 0.1)];
    const { chosen, method } = selectDrawings(items, "cat", { keep: 2 });
    expect(method).toBe("round-robin");
    expect(chosen.map((c) => c.id).sort()).toEqual(["s5-0", "s5-1"]);
  });

  it("falls back to the top scores when fewer than `keep` are eligible", () => {
    const items = [
      { id: "low", size: { strokes: 5, points: 40 }, score: 0.2 },
      { id: "best", size: { strokes: 6, points: 40 }, score: 0.9 },
      { id: "mid", size: { strokes: 7, points: 40 }, score: 0.4 },
    ];
    const { chosen, eligible, method } = selectDrawings(items, "cat", { keep: 2 });
    expect(method).toBe("top-score");
    expect(eligible).toBe(1);
    expect(chosen.map((c) => c.id)).toEqual(["best", "mid"]);
  });

  it("is deterministic without Math.random, and the seed comes from the category", () => {
    const random = vi.spyOn(Math, "random");
    const items = [...group(4, 40), ...group(5, 40), ...group(6, 40), ...group(7, 40)];
    const ids = (category: string) => selectDrawings(items, category).chosen.map((c) => c.id);
    expect(ids("cat")).toEqual(ids("cat"));
    expect(ids("cat")).not.toEqual(ids("dog"));
    expect(random).not.toHaveBeenCalled();
  });

  it("rejects a non-positive keep", () => {
    expect(() => selectDrawings([], "cat", { keep: 0 })).toThrow(RangeError);
  });
});
