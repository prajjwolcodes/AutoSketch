// Offline Quick, Draw! pipeline (docs/specs/04-backend-api.md §2).
// Usage: pnpm --filter quickdraw build-data --only=cat[,dog,...]
// Writing apps/api/public/data/ and the full all-categories build (--concurrency) come in T1.3.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { categoryUrl, scanNdjson, type ScanResult } from "./src/scan";
import { scoreCandidates, type Spread } from "./src/score";
import { MIN_ELIGIBLE_SCORE, selectDrawings } from "./src/select";

/** Spec 04 §2 step 3. */
const MAX_CANDIDATES = 3000;

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { only: { type: "string" } } });
  const known = await readCategories();
  const only = values.only
    ?.split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (!only || only.length === 0) {
    throw new Error(
      "Pass --only=<category>[,<category>...]; the full build isn't implemented yet.",
    );
  }
  const unknown = only.filter((name) => !known.includes(name));
  if (unknown.length > 0) {
    throw new Error(`Not in categories.txt: ${unknown.join(", ")}`);
  }

  for (const category of only) {
    const started = Date.now();
    const scan = await scanNdjson(categoryUrl(category), { maxCandidates: MAX_CANDIDATES });
    const { stats, scored } = scoreCandidates(scan.candidates);
    const { chosen, eligible, method } = selectDrawings(scored, category);
    console.log(describe(category, scan, Date.now() - started));
    if (stats === null) continue;
    console.log(`  candidates: strokes ${spread(stats.strokes)}; points ${spread(stats.points)}`);
    const range = (values: number[]) => `${Math.min(...values)}–${Math.max(...values)}`;
    console.log(
      `  eligible (score ≥ ${MIN_ELIGIBLE_SCORE}): ${eligible}; chose ${chosen.length} by ${method}: ` +
        `strokes ${range(chosen.map((c) => c.size.strokes))}, ` +
        `points ${range(chosen.map((c) => c.size.points))}, ` +
        `scores ${range(chosen.map((c) => Number(c.score.toFixed(3))))}`,
    );
    const perStrokes = new Map<number, number>();
    for (const c of chosen)
      perStrokes.set(c.size.strokes, (perStrokes.get(c.size.strokes) ?? 0) + 1);
    console.log(
      "  chosen per stroke count: " +
        [...perStrokes]
          .sort(([a], [b]) => a - b)
          .map(([strokes, n]) => `${strokes}:${n}`)
          .join(" "),
    );
  }
}

function spread({ median, iqr }: Spread): string {
  return `median ${median}, IQR ${iqr}`;
}

async function readCategories(): Promise<string[]> {
  const text = await readFile(new URL("./categories.txt", import.meta.url), "utf8");
  return text.split("\n").filter((line) => line !== "");
}

function describe(category: string, scan: ScanResult, ms: number): string {
  const mb = (bytes: number) => `${(bytes / 1_000_000).toFixed(2)} MB`;
  const read =
    scan.totalBytes === null
      ? `read ${mb(scan.bytesRead)} (${scan.bytesRead} bytes)`
      : `read ${mb(scan.bytesRead)} of ${mb(scan.totalBytes)} ` +
        `(${scan.bytesRead} bytes, ${((scan.bytesRead / scan.totalBytes) * 100).toFixed(1)}%)`;
  const end = scan.stoppedEarly
    ? `reached ${MAX_CANDIDATES} candidates, request aborted`
    : "read to end of file";
  return (
    `${category}: ${read}; ${scan.linesScanned} lines scanned, ` +
    `${scan.candidates.length} candidates, ${scan.invalidLines} invalid; ${end} (${ms} ms)`
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
