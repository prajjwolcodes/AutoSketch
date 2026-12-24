// Writes the categories with their templates: out/categories.html (gitignored), with pictures, and the
// list docs/reports/categories-m11.md.
// Usage: pnpm --filter recipes categories
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { categoriesPage, categoriesReport, wordsShown } from "./src/categories-page";
import { drawExamples } from "./src/examples";
import { loadLibrary } from "./src/library";
import { readParts } from "./src/read";
import { readTables } from "./src/tables";

const library = loadLibrary();
const tables = readTables(library);
const words = wordsShown(tables, library);
const examples = drawExamples(tables, library, readParts(library));
for (const [name, list] of examples) {
  const notes = list.flatMap(({ recipe, rendered: { rich } }) => [
    ...rich.scene.skipped.map((s) => `${recipe.word}: ${s.what} not filled, ${s.why}`),
    ...rich.scene.missing.map((what) => `${recipe.word}: ${what}`),
  ]);
  console.log(
    `${name.padEnd(12)} ${String(words.get(name)?.length ?? 0).padStart(4)}  ${notes.join("; ")}`,
  );
}
const out = new URL("./out/", import.meta.url);
mkdirSync(out, { recursive: true });
const files = [
  [new URL("categories.html", out), categoriesPage(tables, library, examples, new Date())],
  [
    new URL("../../docs/reports/categories-m11.md", import.meta.url),
    categoriesReport(tables, library),
  ],
] as const;
for (const [file, text] of files) {
  writeFileSync(file, text);
  console.log(`Wrote ${fileURLToPath(file)}`);
}
