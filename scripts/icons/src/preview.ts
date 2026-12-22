// HTML preview of icon drawings, for judging them by eye before building the index
// (docs/specs/08-icon-source.md §6). Each word gets one card per set that has it: the drawing as
// the bot would draw it (polylines at about the game's line width) next to the original icon.
import type { Stroke } from "@autosketch/shared";

export type PreviewCard = {
  prefix: string;
  setName: string;
  licence: string;
  icon: string;
  /** The original icon, for reference. */
  body: string;
  viewBox: { width: number; height: number };
  strokes: Stroke[];
  points: number;
  paint: "stroke" | "fill";
  via: string;
};
export type PreviewWord = { word: string; cards: PreviewCard[] };

/**
 * The line width in the 256 box that matches the game: the drawing fills 76% of a 600 px high
 * canvas (fitStrokes' 12% margin), so 255 units ≈ 456 px, and the auto brush is 10 px (spec 03 §4).
 */
export const GAME_LINE_WIDTH = (10 * 255) / (600 * 0.76);

/** Moves at Fast (13 ms each), 30 ms after each stroke, 500 ms overhead (spec 03 §3). */
export function fastDrawMs(strokes: readonly Stroke[]): number {
  return 500 + strokes.reduce((ms, [xs]) => ms + Math.max(0, xs.length - 1) * 13 + 30, 0);
}

export function renderPreview(
  words: readonly PreviewWord[],
  meta: { generatedAt: Date; seed: number; pool: number; note: string },
): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>AutoSketch: icon drawings preview</title>
<style>
  body { font: 14px/1.4 system-ui, sans-serif; margin: 24px; color: #111; background: #fff; }
  h2 { margin: 28px 0 6px; font-size: 18px; }
  .meta { color: #555; margin: 0 0 8px; max-width: 980px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; }
  figure { margin: 0; border: 1px solid #ddd; border-radius: 6px; padding: 8px; width: 230px; }
  figure.fill { border-color: #e7b416; background: #fffbea; }
  .pair { display: flex; gap: 6px; align-items: flex-start; }
  .drawn { width: 160px; height: 160px; background: #fff; border: 1px solid #eee; }
  .orig { width: 56px; height: 56px; color: #888; }
  figcaption { font-size: 12px; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .tag { display: inline-block; padding: 0 4px; border-radius: 3px; background: #eee; }
  .tag.fill { background: #f7d774; }
</style>
</head>
<body>
<h1>Icon drawings preview</h1>
<p class="meta">Generated ${esc(meta.generatedAt.toISOString())}. ${words.length} words picked at
random (seed ${meta.seed}) from the ${meta.pool} words of the skribbl.io list that only icons can
draw (no Quick, Draw! match). Each card shows the drawing as AutoSketch would send it (its
polylines, at about the game's line width) and the original icon at small size.
<b>Yellow cards</b> come from fill-based sets: their paths outline a filled shape, so every line is
drawn twice, once along each edge. ${esc(meta.note)}</p>
${words.map(renderWord).join("\n")}
</body>
</html>
`;
}

function renderWord({ word, cards }: PreviewWord): string {
  return `<section>
<h2>${esc(word)}</h2>
<div class="row">
${cards.map(renderCard).join("\n")}
</div>
</section>`;
}

function renderCard(card: PreviewCard): string {
  const lines = card.strokes
    .map(([xs, ys]) => {
      const pts = xs.map((x, i) => `${x},${ys[i] ?? 0}`).join(" ");
      return xs.length === 1
        ? `<circle cx="${xs[0]}" cy="${ys[0]}" r="${(GAME_LINE_WIDTH / 2).toFixed(2)}" fill="#000"/>`
        : `<polyline points="${pts}"/>`;
    })
    .join("");
  const pad = 20;
  const drawn = `<svg class="drawn" viewBox="${-pad} ${-pad} ${255 + 2 * pad} ${255 + 2 * pad}"><g fill="none" stroke="#000" stroke-width="${GAME_LINE_WIDTH.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${lines}</g></svg>`;
  const orig = `<svg class="orig" viewBox="0 0 ${card.viewBox.width} ${card.viewBox.height}">${card.body}</svg>`;
  const seconds = (fastDrawMs(card.strokes) / 1000).toFixed(1);
  return `<figure class="${card.paint}">
<div class="pair">${drawn}${orig}</div>
<figcaption><b>${esc(card.prefix)}:${esc(card.icon)}</b> <span class="tag ${card.paint}">${card.paint === "fill" ? "fill outline" : "stroke"}</span>${card.via === "plural" ? ' <span class="tag">plural</span>' : ""}<br>
${card.strokes.length} strokes · ${card.points} pts · ${seconds} s at Fast<br>
${esc(card.setName)} · ${esc(card.licence)}</figcaption>
</figure>`;
}

function esc(text: string): string {
  return text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string,
  );
}
