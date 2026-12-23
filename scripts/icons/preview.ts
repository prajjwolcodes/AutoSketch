// Writes out/preview.html: the review page (docs/specs/08-icon-source.md §8) as a file. Opened from
// disk, its "Export rejects" downloads deny.json; `pnpm --filter icons review` serves the same page
// and saves review/deny.json directly.
// Usage: pnpm --filter icons preview [--sample=150 --seed=1 | --words=robot,iron] [--out=preview.html]
//   which words: as for `review` (review.ts).
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { renderReviewPage } from "./src/preview";
import { loadRun, reviewOf, warnIfStale } from "./src/run";
import { choosePage, PAGE_OPTIONS } from "./src/sample";

const OUT_DIR = new URL("./out/", import.meta.url);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { out: { type: "string", default: "preview.html" }, ...PAGE_OPTIONS },
  });
  const run = await loadRun();
  warnIfStale(run);
  const page = choosePage(reviewOf(run), values);
  await mkdir(OUT_DIR, { recursive: true });
  const file = new URL(values.out, OUT_DIR);
  await writeFile(file, renderReviewPage(page));
  console.log(`${page.words.length} words to review.`);
  console.log(`Wrote ${fileURLToPath(file)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
