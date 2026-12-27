// Writes what the API serves scenes from, apps/api/public/data/scenes/ (docs/specs/11-scene-recipes.md
// §11): the recipes by hand and by rule, and their parts. Deterministic: the same tables, rejects and
// drawings give the same bytes. Takes about half a minute.
// Usage: pnpm --filter recipes build-data
import { fileURLToPath } from "node:url";
import { loadLibrary } from "./src/library";
import { currentSceneData, SCENES_DIR, writeSceneData } from "./src/scene-data";

const started = performance.now();
console.log("Making the recipes…");
const { data, byHand, dropped } = await currentSceneData(loadLibrary());
for (const { word, problems } of dropped) console.warn(`Dropped "${word}": ${problems.join("; ")}`);

const { index, rewritten, bytes } = writeSceneData(SCENES_DIR, data, new Date());
const parts = Object.keys(data.parts.drawings).length;
console.log(
  `${data.words} words with a recipe, ${byHand.length} of them by hand; ${parts} words for their parts.`,
);
console.log(`${data.buckets.length + 1} files, ${Math.round(bytes / 1024)} KB in all.`);
console.log(
  `index.json: dataHash ${index.dataHash}, ` +
    (rewritten ? "written" : `unchanged since ${index.generatedAt}`) +
    `, in ${fileURLToPath(SCENES_DIR)}, after ${Math.round((performance.now() - started) / 1000)} s`,
);
