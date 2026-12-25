// The doodle review (docs/specs/04-backend-api.md §2a): every shipped doodle of the categories most prone
// to rude ones, to click on. "Export rejects" writes review/rejected-doodles.json when the page is served by
// `pnpm --filter quickdraw review`, or downloads it when opened as a file.
import { reviewClient } from "@autosketch/icons/review-client";
import type { CategoryData, Stroke } from "@autosketch/shared";
import type { Prone } from "./prone";
import { doodleKey } from "./rejects";

export type DoodlesPage = {
  /** The categories in the page's order, each with the doodles that are in its data file. */
  sections: readonly (Prone & Pick<CategoryData, "drawings">)[];
  /** How many categories there are in all. */
  allCategories: number;
  /** The list when the page was made: the doodles on it that are still in the data are shown as rejected. */
  rejects: ReadonlySet<string>;
  generatedAt: Date;
};

/** How the page keeps and writes its list: `state.doodles`. */
export const CLIENT = {
  keys: ["doodles"],
  draft: "autosketch-doodle-review-draft",
  file: "rejected-doodles.json",
  folder: "scripts/quickdraw/review",
  command: "pnpm --filter quickdraw review",
} as const;

export function doodlesPage(page: DoodlesPage): string {
  const { sections, rejects } = page;
  const shown = new Set(
    sections.flatMap(({ category, drawings }) => drawings.map(({ id }) => doodleKey(category, id))),
  );
  const gone = [...rejects].filter((key) => !shown.has(key));
  const doubtful = sections.reduce((sum, section) => sum + doubtfulOf(section).length, 0);
  const list = { version: 1, doodles: [...rejects] };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>AutoSketch: doodle review</title>
<style>${STYLE}</style>
</head>
<body>
<header class="intro">
  <h1>Doodle review</h1>
  <p><b>Click every doodle that is rude.</b> Click again to undo. Then press <b>Export rejects</b>.</p>
  <details><summary class="meta">About this page</summary>
  <p class="meta">${shown.size} doodles: all that we ship of the ${sections.length} categories (of ${page.allCategories}) most prone to rude
  ones. Above each category is why it is here. ${doubtful} doodles with an orange corner looked doubtful, so look at
  those first; nothing is rejected until you click it.</p>
  <p class="meta">A rejected doodle leaves the data: the bot can't draw it any more, as an outline or in a coloured
  scene, for any word. No other doodle takes its place. After the export,
  <code>pnpm --filter quickdraw build-data</code> takes the rejects out of the data files.</p>
  ${gone.length === 0 ? "" : `<p class="meta">Rejected before and no longer in the data${gone.length > 12 ? `: ${gone.length} doodles` : `, so not shown: ${escape(gone.join(", "))}`}.</p>`}
  <p class="meta">Made ${page.generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC by <code>pnpm --filter quickdraw doodles</code>;
  <code>--only=face,fan</code> shows other categories. Doodles: Quick, Draw! by Google Creative Lab, CC BY 4.0.</p>
  </details>
</header>
<div class="top">
  <div class="bar">
    <button type="button" id="export">Export rejects</button>
    <button type="button" id="discard" hidden>Discard unsaved changes</button>
    <label>Category <select id="category">
      <option value="">all</option>
      ${sections.map(({ category }) => `<option>${escape(category)}</option>`).join("")}
    </select></label>
    <label>Show <select id="show">
      <option value="">every doodle (${shown.size})</option>
      <option value="doubtful">looked doubtful (${doubtful})</option>
      <option value="rejected">rejected</option>
    </select></label>
    <span id="status" role="status"></span>
  </div>
  <p class="meta" id="counts"></p>
</div>
<main>
${sections.map(sectionHtml).join("\n")}
</main>
<script type="application/json" id="review-state">${json({ list })}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

const doubtfulOf = ({ doubtful = [], drawings }: DoodlesPage["sections"][number]) =>
  drawings.filter(({ id }) => doubtful.includes(id)).map(({ id }) => id);

function sectionHtml(section: DoodlesPage["sections"][number]): string {
  const { category, why, drawings } = section;
  const doubtful = doubtfulOf(section);
  const doodles = drawings.map(({ id, strokes }, i) => {
    const key = escape(doodleKey(category, id));
    const mark = doubtful.includes(id) ? " doubtful" : "";
    return `<button type="button" class="doodle${mark}" aria-pressed="false" aria-label="${escape(category)}, ${i + 1}" data-key="${key}" title="${key}">${svg(strokes)}</button>`;
  });
  return `<section data-category="${escape(category)}">
<h2>${escape(category)}</h2>
<p class="meta">${escape(why)}</p>
<div class="doodles">${doodles.join("")}</div>
</section>`;
}

function svg(strokes: readonly Stroke[]): string {
  const lines = strokes.map(([xs, ys]) => {
    const points = xs.map((x, i) => `${x},${ys[i] ?? 0}`);
    // A dot needs a second point to be drawn at all.
    if (points.length === 1) points.push(points[0]!);
    return `<polyline points="${points.join(" ")}"/>`;
  });
  return `<svg viewBox="-6 -6 267 267" aria-hidden="true">${lines.join("")}</svg>`;
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** JSON for a <script type="application/json"> element: `<` escaped so nothing can close it. */
const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

const STYLE = `
  :root { color-scheme: light; }
  body { font: 14px/1.4 system-ui, sans-serif; margin: 0; color: #111; background: #fff; }
  .intro { padding: 12px 24px 0; }
  .top { position: sticky; top: 0; z-index: 1; background: #fff; border-bottom: 1px solid #ddd; padding: 4px 24px 2px; }
  main { padding: 0 24px 40px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  h2 { margin: 18px 0 0; font-size: 17px; }
  p { margin: 0 0 6px; max-width: 1100px; }
  .meta { color: #555; }
  .bar { display: flex; gap: 8px 12px; align-items: center; flex-wrap: wrap; margin: 6px 0; }
  .bar button, .bar select { font: inherit; padding: 4px 10px; }
  #export { background: #15803d; color: #fff; border: 0; border-radius: 4px; }
  #status { color: #555; }
  section { content-visibility: auto; contain-intrinsic-size: auto 420px; }
  .doodles { display: flex; flex-wrap: wrap; gap: 6px; }
  .doodle { position: relative; width: 118px; height: 118px; padding: 4px; box-sizing: border-box; border: 1px solid #ddd; border-radius: 5px; background: #fff; cursor: pointer; overflow: hidden; }
  .doodle:hover { border-color: #888; }
  .doodle svg { display: block; width: 100%; height: 100%; }
  .doodle polyline { fill: none; stroke: #111; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; }
  .doodle.doubtful::before { content: ""; position: absolute; top: 0; right: 0; border: 9px solid; border-color: #f59e0b #f59e0b transparent transparent; }
  .doodle[aria-pressed="true"] { border: 2px dashed #dc2626; padding: 3px; }
  .doodle[aria-pressed="true"] svg { opacity: .3; }
  .doodle[aria-pressed="true"]::after { content: "rejected"; position: absolute; right: 4px; bottom: 4px; background: #dc2626; color: #fff; font: bold 11px system-ui, sans-serif; padding: 0 5px; border-radius: 3px; }
  @media (max-width: 760px) {
    main, .intro, .top { padding-left: 10px; padding-right: 10px; }
    .doodle { width: 92px; height: 92px; }
  }
`;

/** The page's script: plain browser JavaScript, so it runs from a file:// URL too. */
const SCRIPT = `
"use strict";
const initial = JSON.parse(document.getElementById("review-state").textContent);
${reviewClient(CLIENT)}
const doodles = [...document.querySelectorAll(".doodle")];
const keys = new Set(doodles.map((doodle) => doodle.dataset.key));
function render() {
  for (const doodle of doodles) doodle.setAttribute("aria-pressed", String(state.doodles.has(doodle.dataset.key)));
  const here = [...state.doodles].filter((key) => keys.has(key)).length;
  const before = state.doodles.size - here;
  document.getElementById("counts").textContent =
    here + " rejected on this page" + (before > 0 ? ", " + before + " elsewhere or before" : "") +
    (unsaved() ? " (not exported yet)" : "") + ".";
  filter();
  saveDraft();
}
function filter() {
  const category = document.getElementById("category").value;
  const show = document.getElementById("show").value;
  for (const section of document.querySelectorAll("section")) {
    let any = false;
    for (const doodle of section.querySelectorAll(".doodle")) {
      const shown =
        (category === "" || section.dataset.category === category) &&
        (show === "" || (show === "rejected" ? state.doodles.has(doodle.dataset.key) : doodle.classList.contains("doubtful")));
      doodle.hidden = !shown;
      if (shown) any = true;
    }
    section.hidden = !any;
  }
}
document.addEventListener("click", (event) => {
  const doodle = event.target.closest(".doodle");
  if (doodle !== null) toggle(state.doodles, doodle.dataset.key);
});
for (const id of ["category", "show"]) document.getElementById(id).addEventListener("input", filter);
start();
`;
