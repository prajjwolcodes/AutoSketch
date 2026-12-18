// Filter, relative scoring and selection on the fixture ndjson files (test/fixtures/). Each record's
// key_id names the case it covers.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { measure, passesFilter } from "./filter";
import { parseRecord } from "./record";
import { pickTop, scoreCandidates } from "./score";
import { selectDrawings } from "./select";

/** Reads a fixture from disk and runs parse → filter → score on it, as the pipeline does. */
function load(name: string) {
  const lines = readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line !== "");
  const records = lines.map(parseRecord);
  const valid = records.flatMap((r) => (r === null ? [] : [{ ...r, size: measure(r.drawing) }]));
  const candidates = valid
    .filter((r) => passesFilter(r.recognized, r.size))
    .map((r) => ({ id: r.key_id, size: r.size }));
  return { records, valid, candidates, ...scoreCandidates(candidates) };
}

const perStrokes = (items: ReadonlyArray<{ size: { strokes: number } }>) => {
  const counts: Record<number, number> = {};
  for (const item of items) counts[item.size.strokes] = (counts[item.size.strokes] ?? 0) + 1;
  return counts;
};

describe("sample.ndjson: filter and scoring", () => {
  const { records, valid, candidates, stats, scored } = load("sample.ndjson");
  const scoreOf = Object.fromEntries(scored.map((c) => [c.id, c.score]));

  it("rejects malformed and out-of-spec lines", () => {
    expect(records.filter((r) => r === null)).toHaveLength(3); // bad JSON, bad shape, 256
  });

  it("drops unrecognized lines and lines outside 1–25 strokes / 2–400 points", () => {
    expect(valid.filter((r) => !passesFilter(r.recognized, r.size)).map((r) => r.key_id)).toEqual([
      "unrecognized",
      "zero-strokes",
      "too-many-strokes",
      "too-few-points", // 1 stroke, 1 point
      "too-many-points",
    ]);
  });

  it("keeps a one-stroke, two-point drawing (the new minimums)", () => {
    expect(candidates.find((c) => c.id === "min-limits")?.size).toEqual({ strokes: 1, points: 2 });
  });

  it("computes the category's medians and IQRs from the kept lines only", () => {
    expect(candidates).toHaveLength(7);
    expect(stats).toEqual({ strokes: { median: 8, iqr: 3 }, points: { median: 60, iqr: 15 } });
  });

  it("scores each kept line relative to those stats, clamped to [0, 1]", () => {
    expect(scoreOf["at-median"]).toBe(1);
    expect(scoreOf["near-low"]).toBeCloseTo(2 / 3, 10);
    expect(scoreOf["near-high"]).toBeCloseTo(2 / 3, 10);
    expect(scoreOf["mixed-a"]).toBeCloseTo(1 / 3, 10);
    expect(scoreOf["mixed-b"]).toBeCloseTo(1 / 3, 10);
    expect(scoreOf["min-limits"]).toBe(0); // 1 - (7/3 + 58/15)/2 = -2.1 before clamping
    expect(scoreOf["max-limits"]).toBe(0);
  });

  it("ranks best first, equal scores in file order", () => {
    expect(pickTop(scored, 5).map((c) => c.id)).toEqual([
      "at-median",
      "near-low",
      "near-high",
      "mixed-a",
      "mixed-b",
    ]);
  });
});

describe("sample.ndjson: selection fallback", () => {
  it("falls back to the top 30 by score when fewer than 30 are eligible", () => {
    const { scored } = load("sample.ndjson");
    const { chosen, eligible, method } = selectDrawings(scored, "cat");
    expect(eligible).toBe(3); // at-median, near-low, near-high
    expect(method).toBe("top-score");
    expect(chosen.map((c) => c.id)).toEqual([
      "at-median",
      "near-low",
      "near-high",
      "mixed-a",
      "mixed-b",
      "min-limits",
      "max-limits",
    ]);
  });
});

describe("varied.ndjson: proportional selection", () => {
  it("has enough eligible candidates for the proportional pick", () => {
    const { stats, scored } = load("varied.ndjson");
    expect(stats).toEqual({ strokes: { median: 7, iqr: 2 }, points: { median: 35, iqr: 14.25 } });
    expect(perStrokes(scored.filter((c) => c.score >= 0.5))).toEqual({ 6: 9, 7: 18, 8: 10 });
  });

  it("chooses 30 eligible drawings, in proportion to each stroke count's eligibles", () => {
    const { chosen, eligible, method } = selectDrawings(load("varied.ndjson").scored, "cat");
    expect(eligible).toBe(37);
    expect(method).toBe("proportional");
    expect(chosen).toHaveLength(30);
    expect(new Set(chosen.map((c) => c.id)).size).toBe(30);
    expect(chosen.every((c) => c.score >= 0.5)).toBe(true);
    // Shares of 30 for 9, 18 and 10 eligibles out of 37: 7.30, 14.59, 8.11. Whole parts give 29;
    // the largest remainder (0.59, the 7-stroke group) gets the 30th.
    expect(perStrokes(chosen)).toEqual({ 6: 7, 7: 15, 8: 8 });
  });

  it("is deterministic: the same input gives the same 30", () => {
    const first = selectDrawings(load("varied.ndjson").scored, "cat").chosen.map((c) => c.id);
    const second = selectDrawings(load("varied.ndjson").scored, "cat").chosen.map((c) => c.id);
    expect(second).toEqual(first);
    // The seed comes from the category name: another name gives another (equally valid) pick.
    const other = selectDrawings(load("varied.ndjson").scored, "dog").chosen.map((c) => c.id);
    expect(other).not.toEqual(first);
  });
});
