// Offline Quick, Draw! pipeline (docs/specs/04-backend-api.md §2).
// Usage: pnpm --filter quickdraw build-data --only=cat[,dog,...]
// Writing apps/api/public/data/ and the full all-categories build (--concurrency) come in T1.3.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { categoryUrl, scanNdjson, type ScanResult } from "./src/scan";
import { pickTop, scoreCandidates, type Spread } from "./src/score";

/** Spec 04 §2 step 3. */
const MAX_CANDIDATES = 3000;
/** Spec 04 §2 step 4. */
const KEEP = 30;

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
    const kept = pickTop(scored, KEEP);
    console.log(describe(category, scan, Date.now() - started));
    if (stats === null) continue;
    console.log(`  candidates: strokes ${spread(stats.strokes)}; points ${spread(stats.points)}`);
    const range = (values: number[]) => `${Math.min(...values)}–${Math.max(...values)}`;
    console.log(
      `  kept top ${kept.length}: strokes ${range(kept.map((c) => c.size.strokes))}, ` +
        `points ${range(kept.map((c) => c.size.points))}; ` +
        `${scored.filter((c) => c.score === 1).length} candidates score 1`,
    );
    console.log("  best scores:");
    for (const c of kept.slice(0, 3)) {
      console.log(
        `    ${c.score.toFixed(4)}  ${c.size.strokes} strokes, ${c.size.points} points  (key_id ${c.id})`,
      );
    }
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
