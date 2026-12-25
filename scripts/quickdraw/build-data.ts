// Offline Quick, Draw! pipeline (docs/specs/04-backend-api.md §2): writes apps/api/public/data/.
// Usage: pnpm --filter quickdraw build-data [--only=cat,dog] [--concurrency=4] [--force]
// Categories whose data file exists are skipped unless --force, so an interrupted build resumes. The doodles
// on review/rejected-doodles.json are left out, and taken out of files that exist: run it after a review.
import { parseArgs } from "node:util";
import { buildData, dataFileSizes, reportLines } from "./src/build";
import { parseOnly, readCategories } from "./src/categories";
import { DATA_DIR } from "./src/output";
import { readRejects } from "./src/rejects";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      only: { type: "string" },
      concurrency: { type: "string", default: "4" },
      force: { type: "boolean", default: false },
    },
  });
  const concurrency = Number(values.concurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error(`--concurrency must be a positive integer, got ${values.concurrency}`);
  }
  const allCategories = await readCategories();
  const categories = parseOnly(values.only, allCategories) ?? allCategories;

  const started = Date.now();
  const report = await buildData({
    categories,
    allCategories,
    outDir: DATA_DIR,
    concurrency,
    force: values.force,
    rejects: await readRejects(),
  });
  const sizes = await dataFileSizes(DATA_DIR, report.indexed);
  console.log("");
  for (const line of reportLines(report, sizes, Date.now() - started)) console.log(line);
  if (report.outcomes.some((o) => o.status === "failed")) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
