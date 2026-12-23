// Writes out/preview.html: the review page (docs/specs/08-icon-source.md §8) as a file. Opened from
// disk, its "Export rejects" downloads deny.json; `pnpm --filter icons review` serves the same page
// and saves review/deny.json directly.
// Usage: pnpm --filter icons preview [--count=30 --seed=8] [--words=robot,iron] [--out=preview.html]
//   no options: every list word icons would draw after the automatic filter.
//   --count: that many of those words, picked at random with --seed. --words: these words.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { seededRandom } from "@autosketch/shared";
import { renderReviewPage } from "./src/preview";
import { buildReview } from "./src/review-data";
import { loadRun, runNotes, warnIfStale } from "./src/run";
import { emptyDenyList } from "./src/deny";

const OUT_DIR = new URL("./out/", import.meta.url);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      count: { type: "string" },
      seed: { type: "string", default: "8" },
      words: { type: "string" },
      out: { type: "string", default: "preview.html" },
    },
  });
  const run = await loadRun();
  warnIfStale(run);
  const page = buildReview(run.results, run.sets, run.checks.deny ?? emptyDenyList(), {
    generatedAt: new Date(),
    notes: runNotes(run),
  });
  if (values.words !== undefined) {
    const wanted = new Set(values.words.split(",").map((w) => w.trim().toLowerCase()));
    page.words = page.words.filter((w) => wanted.has(w.word.toLowerCase()));
    page.coverage = null;
  } else if (values.count !== undefined) {
    // Fisher–Yates with the seeded RNG, then the first `count`.
    const random = seededRandom(Number(values.seed));
    const shuffled = [...page.words];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [
        shuffled[j] as (typeof shuffled)[number],
        shuffled[i] as (typeof shuffled)[number],
      ];
    }
    page.words = shuffled.slice(0, Number(values.count));
    page.coverage = null;
  }
  await mkdir(OUT_DIR, { recursive: true });
  const file = new URL(values.out, OUT_DIR);
  await writeFile(file, renderReviewPage(page));
  console.log(`${page.words.length} words to review, ${page.dropped.length} dropped by the filter`);
  console.log(`Wrote ${fileURLToPath(file)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
