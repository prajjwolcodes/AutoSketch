// Writes out/preview.html: each category's 30 chosen drawings in a 6×5 grid, to check by eye, without
// those that the user rejected.
// Usage: pnpm --filter quickdraw preview --only=cat[,dog,...]
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseOnly, readCategories } from "./src/categories";
import { runCategory, summarize } from "./src/pipeline";
import { renderPreview, type PreviewSection } from "./src/preview";
import { readRejects, withoutRejects } from "./src/rejects";

const OUT_DIR = new URL("./out/", import.meta.url);

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { only: { type: "string" } } });
  const categories = parseOnly(values.only, await readCategories());
  if (categories === null) throw new Error("Pass --only=<category>[,<category>...]");

  const rejects = await readRejects();
  const sections: PreviewSection[] = [];
  for (const category of categories) {
    const result = await runCategory(category);
    for (const line of summarize(result)) console.log(line);
    sections.push({
      category,
      stats: result.stats,
      eligible: result.selection.eligible,
      method: result.selection.method,
      groups: result.selection.groups,
      drawings: withoutRejects(category, result.selection.chosen, rejects),
    });
  }

  await mkdir(OUT_DIR, { recursive: true });
  const file = new URL("preview.html", OUT_DIR);
  await writeFile(file, renderPreview(sections, new Date()));
  console.log(`Wrote ${fileURLToPath(file)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
