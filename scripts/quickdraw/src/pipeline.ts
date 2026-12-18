// One category through spec 04 §2 steps 1–5: stream, filter, stop, score, choose.
import { categoryUrl, scanNdjson, type Candidate, type ScanResult } from "./scan";
import { scoreCandidates, type CategoryStats, type Spread } from "./score";
import { MIN_ELIGIBLE_SCORE, selectDrawings, type Selection } from "./select";

/** Spec 04 §2 step 3. */
export const MAX_CANDIDATES = 3000;

export type Chosen = Candidate & { score: number };

export type CategoryResult = {
  category: string;
  scan: ScanResult;
  stats: CategoryStats | null;
  selection: Selection<Chosen>;
  ms: number;
};

export async function runCategory(category: string): Promise<CategoryResult> {
  const started = Date.now();
  const scan = await scanNdjson(categoryUrl(category), { maxCandidates: MAX_CANDIDATES });
  const { stats, scored } = scoreCandidates(scan.candidates);
  const selection = selectDrawings(scored, category);
  return { category, scan, stats, selection, ms: Date.now() - started };
}

/** Log lines for one category: bytes read, counts, stats, and what was chosen. */
export function summarize({ category, scan, stats, selection, ms }: CategoryResult): string[] {
  const mb = (bytes: number) => `${(bytes / 1_000_000).toFixed(2)} MB`;
  const read =
    scan.totalBytes === null
      ? `read ${mb(scan.bytesRead)} (${scan.bytesRead} bytes)`
      : `read ${mb(scan.bytesRead)} of ${mb(scan.totalBytes)} ` +
        `(${scan.bytesRead} bytes, ${((scan.bytesRead / scan.totalBytes) * 100).toFixed(1)}%)`;
  const end = scan.stoppedEarly
    ? `reached ${MAX_CANDIDATES} candidates, request aborted`
    : "read to end of file";
  const rate = filterRejectionRate(scan);
  const lines = [
    `${category}: ${read}; ${scan.linesScanned} lines scanned, ` +
      `${scan.candidates.length} candidates, ${scan.invalidLines} invalid; ${end} (${ms} ms)`,
    `  recognized ${recognizedLines(scan)}, unrecognized ${scan.unrecognizedLines}; ` +
      `filters rejected ${scan.rejectedLines} of the recognized ` +
      `(${rate === null ? "n/a" : percent(rate)})`,
  ];
  if (stats === null) return lines;

  const { chosen, eligible, method, groups } = selection;
  const range = (values: number[]) => `${Math.min(...values)}–${Math.max(...values)}`;
  lines.push(
    `  candidates: strokes ${spread(stats.strokes)}; points ${spread(stats.points)}`,
    `  eligible (score ≥ ${MIN_ELIGIBLE_SCORE}): ${eligible}; chose ${chosen.length} by ${method}: ` +
      `strokes ${range(chosen.map((c) => c.size.strokes))}, ` +
      `points ${range(chosen.map((c) => c.size.points))}, ` +
      `scores ${range(chosen.map((c) => Number(c.score.toFixed(3))))}`,
    groups.length > 0
      ? "  slots per stroke count (strokes:slots/eligible): " +
          groups.map((g) => `${g.strokes}:${g.slots}/${g.eligible}`).join(" ")
      : `  chosen per stroke count: ${perStrokeCount(chosen)}`,
  );
  return lines;
}

/** "strokes:count" pairs in ascending stroke order, e.g. "4:2 5:3". */
function perStrokeCount(drawings: readonly { size: { strokes: number } }[]): string {
  const counts = new Map<number, number>();
  for (const d of drawings) counts.set(d.size.strokes, (counts.get(d.size.strokes) ?? 0) + 1);
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([strokes, n]) => `${strokes}:${n}`)
    .join(" ");
}

/** Valid recognized lines scanned: the ones the step 2 size limits were applied to. */
function recognizedLines(scan: ScanResult): number {
  return scan.candidates.length + scan.rejectedLines;
}

/**
 * Share of recognized lines that the stroke/point limits rejected, over the part of the file scanned.
 * Null when no recognized lines were scanned.
 */
export function filterRejectionRate(scan: ScanResult): number | null {
  const recognized = recognizedLines(scan);
  return recognized === 0 ? null : scan.rejectedLines / recognized;
}

/** Report lines listing the categories whose filter rejection rate is above `threshold`. */
export function rejectionSummary(results: readonly CategoryResult[], threshold = 0.5): string[] {
  const high = results.flatMap(({ category, scan }) => {
    const rate = filterRejectionRate(scan);
    return rate !== null && rate > threshold ? [{ category, scan, rate }] : [];
  });
  const heading = `Filters rejected > ${percent(threshold)} of recognized lines`;
  if (high.length === 0) return [`${heading}: none of ${results.length} categories.`];
  return [
    `${heading} in ${high.length} of ${results.length} categories:`,
    ...high
      .sort((a, b) => b.rate - a.rate)
      .map(
        ({ category, scan, rate }) =>
          `  ${category}: ${percent(rate)} (${scan.rejectedLines} of ${recognizedLines(scan)})`,
      ),
  ];
}

function percent(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

function spread({ median, iqr }: Spread): string {
  return `median ${median}, IQR ${iqr}`;
}
