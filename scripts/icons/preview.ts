// Writes out/preview.html: icon drawings for words of the skribbl.io list that only icons can draw,
// picked at random, to check by eye before building the index (docs/specs/08-icon-source.md §6).
// Usage: pnpm --filter icons preview [--count=30] [--seed=8] [--words=robot,iron] [--out=preview.html]
//   --words: these words of the list instead of a random pick (Quick, Draw! words included).
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { seededRandom } from "@autosketch/shared";
import { analyzeWords } from "./src/coverage";
import { iconDrawing } from "./src/icon-drawing";
import { loadSets, readQuickDraw } from "./src/load";
import { renderPreview, type PreviewWord } from "./src/preview";
import { iconSize, SETS } from "./src/sets";
import { readWordList } from "./src/words";

const OUT_DIR = new URL("./out/", import.meta.url);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      count: { type: "string", default: "30" },
      seed: { type: "string", default: "8" },
      words: { type: "string" },
      out: { type: "string", default: "preview.html" },
    },
  });
  const count = Number(values.count);
  const seed = Number(values.seed);
  const sets = await loadSets(SETS);
  const { categories, aliases } = await readQuickDraw();
  const results = analyzeWords(await readWordList(), categories, aliases, sets);
  const pool = results.filter(
    (r) => r.quickdraw === null && Object.values(r.icons).some((m) => m.drawable),
  );
  let picked: typeof results;
  if (values.words !== undefined) {
    const wanted = new Set(values.words.split(",").map((w) => w.trim().toLowerCase()));
    picked = results.filter((r) => wanted.has(r.word.toLowerCase()));
  } else {
    // Fisher–Yates with the seeded RNG, then the first `count`.
    const random = seededRandom(seed);
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [
        shuffled[j] as (typeof shuffled)[number],
        shuffled[i] as (typeof shuffled)[number],
      ];
    }
    picked = shuffled.slice(0, count);
  }

  const words: PreviewWord[] = picked.map((r) => ({
    word: r.word,
    cards: sets.flatMap(({ config, set }) => {
      const match = r.icons[config.prefix];
      if (match === undefined) return [];
      const drawing = iconDrawing(set.json, match.icon);
      if (!drawing.ok) return [];
      return [
        {
          prefix: config.prefix,
          setName: set.info.name,
          licence: set.info.license.title,
          icon: match.icon,
          body: set.json.icons[match.icon]?.body ?? "",
          viewBox: iconSize(set.json, match.icon),
          strokes: drawing.strokes,
          points: drawing.points,
          paint: drawing.paint,
          via: match.via,
        },
      ];
    }),
  }));

  await mkdir(OUT_DIR, { recursive: true });
  const file = new URL(values.out, OUT_DIR);
  const note = `Sets in priority order: ${sets.map((s) => `${s.set.info.name} (${s.set.info.license.title})`).join(", ")}.`;
  await writeFile(
    file,
    renderPreview(words, { generatedAt: new Date(), seed, pool: pool.length, note }),
  );
  console.log(
    `${words.length} words (pool ${pool.length}): ${words.map((w) => w.word).join(", ")}`,
  );
  console.log(`Wrote ${fileURLToPath(file)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
