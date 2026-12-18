// Filter and relative scoring on the fixture ndjson (test/fixtures/sample.ndjson). Each record's
// key_id names the case it covers.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { measure, passesFilter } from "./filter";
import { parseRecord } from "./record";
import { pickTop, scoreCandidates } from "./score";

const lines = readFileSync(new URL("../test/fixtures/sample.ndjson", import.meta.url), "utf8")
  .split("\n")
  .filter((line) => line !== "");

const records = lines.map(parseRecord);
const valid = records.flatMap((r) => (r === null ? [] : [{ ...r, size: measure(r.drawing) }]));
const candidates = valid
  .filter((r) => passesFilter(r.recognized, r.size))
  .map((r) => ({ id: r.key_id, size: r.size }));
const { stats, scored } = scoreCandidates(candidates);
const scoreOf = Object.fromEntries(scored.map((c) => [c.id, c.score]));

describe("fixture ndjson", () => {
  it("rejects malformed and out-of-spec lines", () => {
    expect(records.filter((r) => r === null)).toHaveLength(3); // bad JSON, bad shape, 256
  });

  it("drops the lines that fail the hard limits", () => {
    expect(valid.filter((r) => !passesFilter(r.recognized, r.size)).map((r) => r.key_id)).toEqual([
      "unrecognized",
      "one-stroke",
      "too-many-strokes",
      "too-few-points",
      "too-many-points",
    ]);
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
    expect(scoreOf["min-limits"]).toBe(0); // -1.5 before clamping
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
