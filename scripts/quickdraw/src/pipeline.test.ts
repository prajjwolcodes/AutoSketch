import { describe, expect, it } from "vitest";
import { filterRejectionRate, rejectionSummary, summarize, type CategoryResult } from "./pipeline";
import type { ScanResult } from "./scan";

/** A scan with `kept` candidates and `rejected` recognized lines outside the limits. */
function scan(kept: number, rejected: number, unrecognized = 0): ScanResult {
  return {
    candidates: Array.from({ length: kept }, (_, i) => ({
      id: String(i),
      drawing: [],
      size: { strokes: 1, points: 2 },
    })),
    bytesRead: 1000,
    totalBytes: 10_000,
    linesScanned: kept + rejected + unrecognized,
    invalidLines: 0,
    unrecognizedLines: unrecognized,
    rejectedLines: rejected,
    stoppedEarly: true,
  };
}

const result = (category: string, s: ScanResult): CategoryResult => ({
  category,
  scan: s,
  stats: null,
  selection: { chosen: [], eligible: 0, method: "top-score", groups: [] },
  ms: 1,
});

describe("filterRejectionRate", () => {
  it("is rejected / recognized, ignoring unrecognized lines", () => {
    expect(filterRejectionRate(scan(30, 10, 500))).toBe(0.25);
  });

  it("is null when nothing recognized was scanned", () => {
    expect(filterRejectionRate(scan(0, 0, 5))).toBeNull();
  });
});

describe("rejectionSummary", () => {
  it("lists categories above 50%, highest first", () => {
    const lines = rejectionSummary([
      result("circle", scan(10, 90)),
      result("cat", scan(95, 5)),
      result("line", scan(40, 60)),
      result("exactly-half", scan(50, 50)), // 50% is not above 50%
    ]);
    expect(lines).toEqual([
      "Filters rejected > 50.0% of recognized lines in 2 of 4 categories:",
      "  circle: 90.0% (90 of 100)",
      "  line: 60.0% (60 of 100)",
    ]);
  });

  it("says so when no category is above the threshold", () => {
    expect(rejectionSummary([result("cat", scan(95, 5))])).toEqual([
      "Filters rejected > 50.0% of recognized lines: none of 1 categories.",
    ]);
  });
});

describe("summarize", () => {
  it("reports each category's filter rejection rate", () => {
    expect(summarize(result("cat", scan(30, 10, 500)))[1]).toBe(
      "  recognized 40, unrecognized 500; filters rejected 10 of the recognized (25.0%)",
    );
  });

  it("reports the slots each stroke-count group got", () => {
    const chosen = [1, 1, 2].map((strokes, i) => ({
      id: String(i),
      drawing: [],
      size: { strokes, points: 10 },
      score: 0.8,
    }));
    const lines = summarize({
      ...result("circle", scan(3, 0)),
      stats: { strokes: { median: 1, iqr: 1 }, points: { median: 10, iqr: 1 } },
      selection: {
        chosen,
        eligible: 300,
        method: "proportional",
        groups: [
          { strokes: 1, eligible: 280, slots: 2 },
          { strokes: 2, eligible: 20, slots: 1 },
        ],
      },
    });
    expect(lines.at(-1)).toBe("  slots per stroke count (strokes:slots/eligible): 1:2/280 2:1/20");
  });
});
