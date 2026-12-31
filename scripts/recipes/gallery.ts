// Writes the README's pictures of what AutoSketch draws, on our copy of the game's canvas (docs/specs/
// 11-scene-recipes.md §9): docs/images/gallery.png, six scenes, and docs/images/simple-and-rich.png, one
// drawing in both styles. Also writes apps/api/app/_front/scenes.json: the scenes that the website's front
// page draws (docs/specs/04-backend-api.md §3).
// Usage: pnpm --filter recipes gallery [--words=house,fish --out=gallery]
import type { GameCanvas } from "@autosketch/shared";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { PNG } from "pngjs";
import { loadLibrary } from "./src/library";
import { readParts, readRecipes } from "./src/read";
import { render } from "./src/render";

const COLUMNS = 3;
const GAP = 16;
const GALLERY = "house,beach,fish,rocket,campfire,snowman";
const BOTH_STYLES = "cat";
/** The front page's, in the order it draws them. */
const FRONT_PAGE = ["rocket", "fish", "snowman", "house", "campfire", "cat", "beach"];

const { values } = parseArgs({
  options: { words: { type: "string", default: GALLERY }, out: { type: "string" } },
});
const library = loadLibrary();
const parts = readParts(library);
const { recipes } = readRecipes(library);
const draw = (word: string) => {
  const recipe = recipes.find((r) => r.word === word);
  if (recipe === undefined) throw new Error(`"${word}" has no recipe by hand`);
  return render(recipe, library, parts);
};

const words = values.words.split(",").map((word) => word.trim());
write(
  values.out ?? "gallery",
  words.map((word) => draw(word).rich.scene.canvas),
);
if (values.out === undefined) {
  const { today, rich } = draw(BOTH_STYLES);
  write("simple-and-rich", [today.canvas, rich.scene.canvas]);
  writeScenes();
}

/** Each scene's steps, short: a brush stroke has a `size`, a fill has none; points are x, y, x, y, … */
function writeScenes(): void {
  const scenes = FRONT_PAGE.map((word) => ({
    word,
    steps: draw(word).rich.scene.steps.map(({ tool, colour, size, points }) => ({
      colour,
      ...(tool === "brush" && { size }),
      points: points.flatMap(({ x, y }) => [x, y]),
    })),
  }));
  const file = new URL("../../apps/api/app/_front/scenes.json", import.meta.url);
  writeFileSync(file, `${JSON.stringify(scenes)}\n`);
  console.log(`Wrote ${fileURLToPath(file)}`);
}

/** The canvases at half their size, side by side in rows, each with a thin frame. */
function write(name: string, canvases: readonly GameCanvas[]): void {
  const columns = Math.min(COLUMNS, canvases.length);
  const [first] = canvases;
  if (first === undefined) return;
  const [width, height] = [first.width / 2, first.height / 2];
  const png = new PNG({
    width: columns * (width + GAP) + GAP,
    height: Math.ceil(canvases.length / columns) * (height + GAP) + GAP,
  });
  png.data.fill(255);
  canvases.forEach((canvas, i) => {
    const left = GAP + (i % columns) * (width + GAP);
    const top = GAP + Math.floor(i / columns) * (height + GAP);
    for (let y = -1; y <= height; y++) {
      for (let x = -1; x <= width; x++) {
        const edge = x < 0 || y < 0 || x === width || y === height;
        const to = ((top + y) * png.width + left + x) * 4;
        for (const channel of [0, 1, 2]) {
          png.data[to + channel] = edge ? 200 : average(canvas, x * 2, y * 2, channel);
        }
      }
    }
  });
  const dir = new URL("../../docs/images/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  const file = new URL(`${name}.png`, dir);
  writeFileSync(file, PNG.sync.write(png, { colorType: 2 }));
  console.log(`Wrote ${fileURLToPath(file)}`);
}

/** Of the four pixels from here to the right and down. */
function average({ width, data }: GameCanvas, x: number, y: number, channel: number): number {
  const at = (dx: number, dy: number) => data[((y + dy) * width + x + dx) * 4 + channel] ?? 255;
  return Math.round((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4);
}
