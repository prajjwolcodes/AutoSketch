// The preview page (docs/specs/11-scene-recipes.md §9): every recipe next to today's outline of the
// same word, the time each takes, and the fills that were left out.
import {
  blankCanvas,
  COLOURS,
  drawStroke,
  fillArea,
  paintArea,
  planScene,
  seededRandom,
} from "@autosketch/shared";
import type { GameCanvas, SceneStep } from "@autosketch/shared";
import { PNG } from "pngjs";
import { CANVAS, DRAW_TIME, type Rendered } from "./render";

/** Seconds on the clock, for the example of a drawing that must be shorter. */
export const SHORT_TIMES = [80, 10, 8, 5, 3] as const;

/** How every page of this package looks. */
export const STYLE = `<style>
  :root { color-scheme: light dark; --edge: #8886; --soft: #8882; }
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 1180px; margin: 0 auto; padding: 24px; }
  h1 { font-size: 26px; margin: 0 0 4px; } h2 { font-size: 20px; margin: 0; text-transform: capitalize; }
  p { max-width: 75ch; margin: 8px 0; }
  nav { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 16px 0 8px; }
  section { border-top: 1px solid var(--edge); padding: 20px 0; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 10px; }
  .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-top: 10px; }
  figure { margin: 0; } img { width: 100%; height: auto; display: block; border: 1px solid var(--edge); border-radius: 6px; }
  figcaption { margin-top: 6px; } small { opacity: .75; }
  .skip { background: var(--soft); border-radius: 6px; padding: 6px 10px; margin-top: 10px; }
  @media (max-width: 700px) { .pair { grid-template-columns: 1fr; } }
</style>`;

/** `name` says which recipes these are: "Batch 1", for example. `example` is shown with less time, too. */
export function page(
  name: string,
  rendered: readonly Rendered[],
  example: string,
  generatedAt: Date,
): string {
  const slow = Math.max(...rendered.map(({ rich }) => rich.ms.fast));
  const slowNatural = Math.max(...rendered.map(({ rich }) => rich.ms.natural));
  const skipped = rendered.reduce((sum, { rich }) => sum + rich.scene.skipped.length, 0);
  const shown = rendered.find(({ recipe }) => recipe.word === example);
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>AutoSketch: rich drawings, ${escape(name.toLowerCase())}</title>
${STYLE}
<h1>${escape(name)}: ${rendered.length} words, before and after</h1>
<p>Left: what AutoSketch draws today. Right: the same word from its recipe. Both are drawn by our own
copy of the game's brush and fill, which leaves the same pixels as skribbl.io's.</p>
<p>Times are for speed Fast, with Natural after it. The longest takes ${seconds(slow)} (${seconds(slowNatural)} at
Natural); a drawing may use up to ${seconds(DRAW_TIME * 600)} of the usual ${DRAW_TIME} s.
Fills left out: ${skipped === 0 ? "none" : skipped}.</p>
<nav>${rendered.map(({ recipe }) => `<a href="#${slug(recipe.word)}">${escape(recipe.word)}</a>`).join("")}</nav>
${shown === undefined ? "" : shortOfTime(shown)}
${rendered.map(section).join("\n")}
<p><small>Made ${generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC by
<code>pnpm --filter recipes preview</code>. Drawings: Quick, Draw! by Google (CC BY 4.0) and the icon
sets in the README.</small></p>
</html>
`;
}

function section({ recipe, today, rich }: Rendered): string {
  const { skipped, missing } = rich.scene;
  const notes = [
    ...skipped.map((s) => `${s.what}, ${s.region} (${s.colour}): not filled, ${s.why}`),
    ...missing,
  ];
  return `<section id="${slug(recipe.word)}">
<h2>${escape(recipe.word)}</h2>
<div class="pair">
${figure(today.canvas, `Today: <b>${seconds(today.ms.fast)}</b> <small>(Natural ${seconds(today.ms.natural)})</small>`, `${recipe.word}, as drawn today`)}
${figure(rich.scene.canvas, `Rich: <b>${seconds(rich.ms.fast)}</b> <small>(Natural ${seconds(rich.ms.natural)})</small>`, `${recipe.word}, rich`)}
</div>
<div class="skip">${notes.length === 0 ? "Skipped fills: none" : `Skipped: ${notes.map(escape).join("; ")}`}</div>
</section>`;
}

/** One recipe with less and less time: what goes first. */
function shortOfTime({ recipe, rich }: Rendered): string {
  const figures = SHORT_TIMES.map((secondsLeft) => {
    const plan = planScene(rich.scene.steps, {
      secondsLeft,
      speed: "fast",
      random: seededRandom(1),
    });
    const canvas = blankCanvas(CANVAS.width, CANVAS.height);
    plan.strokes.forEach((points, i) => {
      const step = rich.scene.steps[plan.kept?.[i] ?? -1];
      if (step !== undefined) press(canvas, step, points);
    });
    const caption = `<b>${secondsLeft} s left:</b> ${plan.strokes.length} of ${rich.scene.steps.length} steps, ${seconds(plan.estimatedMs)}`;
    return figure(canvas, caption, `${recipe.word} with ${secondsLeft} seconds left`);
  });
  return `<section id="time">
<h2 style="text-transform:none">When time is short</h2>
<p>A drawing may use 60% of the time left. What surrounds the subject goes first, last part first; the
subject itself is simplified only when nothing else is left to drop.</p>
<div class="row">${figures.join("\n")}</div>
</section>`;
}

/** One step on the canvas, with the points that the plan left it. */
export function press(canvas: GameCanvas, step: SceneStep, points = step.points): void {
  const colour = COLOURS[step.colour];
  if (step.tool === "brush") return drawStroke(canvas, points, step.size ?? 10, colour);
  const area = points[0] === undefined ? null : fillArea(canvas, points[0], colour);
  if (area !== null) paintArea(canvas, area, colour);
}

export function figure(canvas: GameCanvas, caption: string, alt: string): string {
  return `<figure><img alt="${escape(alt)}" width="${canvas.width}" height="${canvas.height}" src="${dataUri(canvas)}"><figcaption>${caption}</figcaption></figure>`;
}

function dataUri({ width, height, data }: GameCanvas): string {
  const png = new PNG({ width, height, colorType: 2 });
  png.data = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return `data:image/png;base64,${PNG.sync.write(png, { colorType: 2 }).toString("base64")}`;
}

export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
export const slug = (word: string) => word.replace(/[^a-z0-9]+/g, "-");
export const escape = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
  );
