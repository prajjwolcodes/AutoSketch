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
  const lines = [
    `${category}: ${read}; ${scan.linesScanned} lines scanned, ` +
      `${scan.candidates.length} candidates, ${scan.invalidLines} invalid; ${end} (${ms} ms)`,
  ];
  if (stats === null) return lines;

  const { chosen, eligible, method } = selection;
  const range = (values: number[]) => `${Math.min(...values)}–${Math.max(...values)}`;
  const perStrokes = new Map<number, number>();
  for (const c of chosen) {
    perStrokes.set(c.size.strokes, (perStrokes.get(c.size.strokes) ?? 0) + 1);
  }
  lines.push(
    `  candidates: strokes ${spread(stats.strokes)}; points ${spread(stats.points)}`,
    `  eligible (score ≥ ${MIN_ELIGIBLE_SCORE}): ${eligible}; chose ${chosen.length} by ${method}: ` +
      `strokes ${range(chosen.map((c) => c.size.strokes))}, ` +
      `points ${range(chosen.map((c) => c.size.points))}, ` +
      `scores ${range(chosen.map((c) => Number(c.score.toFixed(3))))}`,
    "  chosen per stroke count: " +
      [...perStrokes]
        .sort(([a], [b]) => a - b)
        .map(([strokes, n]) => `${strokes}:${n}`)
        .join(" "),
  );
  return lines;
}

function spread({ median, iqr }: Spread): string {
  return `median ${median}, IQR ${iqr}`;
}
