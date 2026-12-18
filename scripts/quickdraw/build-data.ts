// Offline Quick, Draw! pipeline (docs/specs/04-backend-api.md §2).
// Usage: pnpm --filter quickdraw build-data --only=cat[,dog,...]
// Writing apps/api/public/data/ and the full all-categories build (--concurrency) come in T1.3.
import { parseArgs } from "node:util";
import { parseOnly, readCategories } from "./src/categories";
import { rejectionSummary, runCategory, summarize, type CategoryResult } from "./src/pipeline";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { only: { type: "string" } } });
  const categories = parseOnly(values.only, await readCategories());
  const results: CategoryResult[] = [];
  for (const category of categories) {
    const result = await runCategory(category);
    for (const line of summarize(result)) console.log(line);
    results.push(result);
  }
  console.log("");
  for (const line of rejectionSummary(results)) console.log(line);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
