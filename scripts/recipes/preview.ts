// Writes out/preview.html (gitignored): each recipe next to today's outline of its word.
// Usage: pnpm --filter recipes preview [--words=sun,cat]
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadLibrary } from "./src/library";
import { page } from "./src/page";
import { readParts, readRecipes } from "./src/read";
import { render } from "./src/render";

const { values } = parseArgs({ options: { words: { type: "string" } } });
const library = loadLibrary();
const parts = readParts(library);
const { recipes, dropped } = readRecipes(library);
for (const { word, problems } of dropped) console.warn(`Dropped "${word}": ${problems.join("; ")}`);

const wanted = values.words?.split(",").map((word) => word.trim());
const rendered = recipes
  .filter(({ word }) => wanted?.includes(word) ?? true)
  .map((recipe) => render(recipe, library, parts));
for (const { recipe, today, rich } of rendered) {
  const times = [today.ms.fast, rich.ms.fast].map((ms) => `${(ms / 1000).toFixed(1)} s`);
  const notes = [
    ...rich.scene.skipped.map((s) => `${s.what} not filled: ${s.why}`),
    ...rich.scene.missing,
  ];
  console.log(`${recipe.word.padEnd(15)} ${times.join(" → ")}  ${notes.join("; ")}`);
}
const out = new URL("./out/", import.meta.url);
mkdirSync(out, { recursive: true });
const file = new URL("preview.html", out);
writeFileSync(file, page(rendered, "snowman", new Date()));
console.log(`Wrote ${fileURLToPath(file)}`);
