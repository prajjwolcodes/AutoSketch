// Writes out/colours.html (gitignored): the colour review (docs/specs/11-scene-recipes.md §9a) as a file.
// Opened from disk, its "Export rejects" downloads rejects.json; `pnpm --filter recipes review` serves
// the same page and saves review/rejects.json directly.
// Usage: pnpm --filter recipes colours [--words=bat,mouse] [--out=colours.html]
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { makeColoursPage } from "./src/colour-review";

const { values } = parseArgs({
  options: { words: { type: "string" }, out: { type: "string", default: "colours.html" } },
});
const out = new URL("./out/", import.meta.url);
mkdirSync(out, { recursive: true });
const file = new URL(values.out, out);
writeFileSync(file, await makeColoursPage(values.words));
console.log(`Wrote ${fileURLToPath(file)}`);
