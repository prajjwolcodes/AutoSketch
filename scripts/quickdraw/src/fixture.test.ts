// Filter and scoring on the fixture ndjson (test/fixtures/sample.ndjson). Each record's key_id names
// the case it covers.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { measure, passesFilter } from "./filter";
import { parseRecord } from "./record";
import { scoreDrawing } from "./score";

const lines = readFileSync(new URL("../test/fixtures/sample.ndjson", import.meta.url), "utf8")
  .split("\n")
  .filter((line) => line !== "");

type Outcome = { invalid: true } | { id: string; kept: false } | { id: string; score: number };

const outcomes: Outcome[] = lines.map((line) => {
  const record = parseRecord(line);
  if (record === null) return { invalid: true };
  const size = measure(record.drawing);
  return passesFilter(record.recognized, size)
    ? { id: record.key_id, score: scoreDrawing(size) }
    : { id: record.key_id, kept: false };
});

describe("fixture ndjson", () => {
  it("rejects malformed and out-of-spec lines", () => {
    expect(outcomes.filter((o) => "invalid" in o)).toHaveLength(3); // bad JSON, bad shape, 256
  });

  it("drops the lines that fail the filter", () => {
    expect(outcomes.filter((o) => "kept" in o).map((o) => ("id" in o ? o.id : ""))).toEqual([
      "unrecognized",
      "one-stroke",
      "too-many-strokes",
      "too-few-points",
      "too-many-points",
    ]);
  });

  it("scores the kept lines", () => {
    const scores = Object.fromEntries(
      outcomes.flatMap((o) => ("score" in o ? [[o.id, o.score]] : [])),
    );
    expect(Object.keys(scores)).toEqual([
      "ideal",
      "good-a",
      "preferred-edge",
      "min-pass",
      "max-pass",
      "good-b",
    ]);
    expect(scores.ideal).toBe(1);
    expect(scores["good-a"]).toBeCloseTo(0.5625, 10);
    expect(scores["good-b"]).toBeCloseTo(0.5625, 10);
    expect(scores["preferred-edge"]).toBe(0);
    expect(scores["min-pass"]).toBeCloseTo(-0.40625, 10);
    expect(scores["max-pass"]).toBeCloseTo(-2.875, 10);
  });
});
