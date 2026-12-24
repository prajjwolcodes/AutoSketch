import { afterEach, describe, expect, it, vi } from "vitest";
import { allocateSlots, fnv1a32, mulberry32, selectDrawings } from "./select";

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

describe("allocateSlots", () => {
  const slots = (counts: Record<number, number>, keep: number) =>
    Object.fromEntries(
      allocateSlots(
        Object.entries(counts).map(([strokes, eligible]) => ({
          strokes: Number(strokes),
          eligible,
        })),
        keep,
      ).map((g) => [g.strokes, g.slots]),
    );

  it("gives slots in exact proportion when the shares are whole", () => {
    expect(slots({ 1: 10, 2: 20, 3: 30 }, 6)).toEqual({ 1: 1, 2: 2, 3: 3 });
  });

  it("gives a group holding 90% of the eligibles about 90% of 30 slots", () => {
    // Shares 1.8, 27, 1.2: whole parts 1 + 27 + 1 = 29; the largest remainder (0.8) gets the 30th.
    const result = slots({ 6: 30, 7: 450, 8: 20 }, 30);
    expect(result).toEqual({ 6: 2, 7: 27, 8: 1 });
  });

  it("gives every group at least 1, taking those slots from the proportional share of the rest", () => {
    // Shares 27, 1.8, 0.9, 0.3. The last two get 1 each; the other two split the remaining 28
    // as 26.25 and 1.75, and the larger remainder (0.75) gets the leftover slot.
    expect(slots({ 1: 900, 2: 60, 3: 30, 4: 10 }, 30)).toEqual({ 1: 26, 2: 2, 3: 1, 4: 1 });
    expect(slots({ 5: 1000, 9: 1 }, 30)).toEqual({ 5: 29, 9: 1 });
  });

  it("breaks equal remainders by the larger group, then by fewer strokes", () => {
    // Shares 1.5, 2.5, 1.0: one slot left over, tied between the 3- and 5-drawing groups.
    expect(slots({ 1: 3, 2: 5, 3: 2 }, 5)).toEqual({ 1: 1, 2: 3, 3: 1 });
    // Shares 8/3 each: two slots left over, tied three ways.
    expect(slots({ 5: 10, 6: 10, 7: 10 }, 8)).toEqual({ 5: 3, 6: 3, 7: 2 });
  });

  it("always totals exactly keep, at least 1 and at most its size per group, in proportion", () => {
    const random = mulberry32(7);
    const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
    for (let trial = 0; trial < 2000; trial++) {
      const groupCount = int(1, 25);
      const keep = int(groupCount, 40);
      const groups = Array.from({ length: groupCount }, (_, i) => ({
        strokes: i + 1,
        // Mostly small groups, now and then a dominant one.
        eligible: random() < 0.15 ? int(100, 3000) : int(1, 12),
      }));
      const total = groups.reduce((sum, g) => sum + g.eligible, 0);
      if (total < keep) groups[0]!.eligible += keep - total;
      const pool = groups.reduce((sum, g) => sum + g.eligible, 0);

      const result = allocateSlots(groups, keep);
      expect(result.reduce((sum, g) => sum + g.slots, 0)).toBe(keep);
      for (const g of result) {
        expect(g.slots).toBeGreaterThanOrEqual(1);
        expect(g.slots).toBeLessThanOrEqual(g.eligible);
        // Never more than its proportional share rounded up: (slots − 1) × pool < keep × eligible.
        expect((g.slots - 1) * pool).toBeLessThan(keep * g.eligible);
      }
      // A larger group never gets fewer slots than a smaller one (equal ones may differ by a tie).
      for (const a of result) {
        for (const b of result) {
          if (a.eligible > b.eligible) expect(a.slots).toBeGreaterThanOrEqual(b.slots);
        }
      }
    }
    // A second on mains power, five and more on battery.
  }, 60_000);

  it("returns the groups in ascending stroke order", () => {
    const result = allocateSlots(
      [
        { strokes: 9, eligible: 5 },
        { strokes: 2, eligible: 5 },
      ],
      4,
    );
    expect(result.map((g) => g.strokes)).toEqual([2, 9]);
  });

  it("refuses inputs that cannot give every group a slot out of exactly keep", () => {
    expect(() => slots({ 1: 5, 2: 5, 3: 5 }, 2)).toThrow(RangeError); // more groups than slots
    expect(() => slots({ 1: 2, 2: 2 }, 5)).toThrow(RangeError); // fewer candidates than slots
    expect(() => slots({ 1: 0, 2: 9 }, 5)).toThrow(RangeError); // an empty group
  });
});

describe("selectDrawings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives each stroke-count group slots in proportion to its eligible count", () => {
    const items = [...group(6, 30), ...group(7, 450), ...group(8, 20)];
    for (const category of ["cat", "dog", "The Eiffel Tower"]) {
      const { chosen, method, groups } = selectDrawings(items, category);
      expect(method).toBe("proportional");
      expect(perStrokes(chosen)).toEqual({ 6: 2, 7: 27, 8: 1 }); // 90% of the eligibles → 27 of 30
      expect(groups).toEqual([
        { strokes: 6, eligible: 30, slots: 2 },
        { strokes: 7, eligible: 450, slots: 27 },
        { strokes: 8, eligible: 20, slots: 1 },
      ]);
    }
  });

  it("gives a lone small group one slot", () => {
    const items = [...group(5, 1000), ...group(9, 1)];
    expect(perStrokes(selectDrawings(items, "cat").chosen)).toEqual({ 5: 29, 9: 1 });
  });

  it("fills each group's slots with distinct drawings from that group, in stroke order", () => {
    const items = [...group(7, 450), ...group(6, 30), ...group(8, 20)];
    const { chosen } = selectDrawings(items, "cat");
    expect(new Set(chosen.map((c) => c.id)).size).toBe(30);
    expect(chosen.every((c) => c.id.startsWith(`s${c.size.strokes}-`))).toBe(true);
    const strokes = chosen.map((c) => c.size.strokes);
    expect(strokes).toEqual([...strokes].sort((a, b) => a - b));
    // A random pick, not the first 27 of the 7-stroke group in input order.
    const sevens = chosen.filter((c) => c.size.strokes === 7).map((c) => c.id);
    expect(sevens).not.toEqual(group(7, 27).map((c) => c.id));
  });

  it("chooses only eligible candidates (score ≥ 0.5) when there are enough", () => {
    const items = [...group(5, 20, 0.5), ...group(6, 20, 0.49), ...group(7, 20, 0.9)];
    const { chosen, eligible } = selectDrawings(items, "cat");
    expect(eligible).toBe(40);
    expect(chosen).toHaveLength(30);
    expect(chosen.every((c) => c.score >= 0.5)).toBe(true);
  });

  it("uses the proportional pick when exactly `keep` are eligible", () => {
    const items = [...group(5, 2), ...group(6, 1, 0.1)];
    const { chosen, method } = selectDrawings(items, "cat", { keep: 2 });
    expect(method).toBe("proportional");
    expect(chosen.map((c) => c.id).sort()).toEqual(["s5-0", "s5-1"]);
  });

  it("falls back to the top scores when fewer than `keep` are eligible", () => {
    const items = [
      { id: "low", size: { strokes: 5, points: 40 }, score: 0.2 },
      { id: "best", size: { strokes: 6, points: 40 }, score: 0.9 },
      { id: "mid", size: { strokes: 7, points: 40 }, score: 0.4 },
    ];
    const { chosen, eligible, method, groups } = selectDrawings(items, "cat", { keep: 2 });
    expect(method).toBe("top-score");
    expect(eligible).toBe(1);
    expect(groups).toEqual([]);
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

  it("refuses more stroke-count groups than slots", () => {
    const items = [...group(4, 2), ...group(5, 2), ...group(6, 2)];
    expect(() => selectDrawings(items, "cat", { keep: 2 })).toThrow(RangeError);
  });

  it("rejects a non-positive keep", () => {
    expect(() => selectDrawings([], "cat", { keep: 0 })).toThrow(RangeError);
  });
});
