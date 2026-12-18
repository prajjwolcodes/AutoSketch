// Offline Quick, Draw! pipeline (docs/specs/04-backend-api.md §2).
// Usage: pnpm --filter quickdraw build-data --only=cat[,dog,...]
// Writing apps/api/public/data/ and the full all-categories build (--concurrency) come in T1.3.
import { parseArgs } from "node:util";
import { parseOnly, readCategories } from "./src/categories";
import { runCategory, summarize } from "./src/pipeline";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { only: { type: "string" } } });
  const categories = parseOnly(values.only, await readCategories());
  for (const category of categories) {
    for (const line of summarize(await runCategory(category))) console.log(line);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
