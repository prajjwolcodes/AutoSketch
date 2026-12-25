// The colour review (docs/specs/11-scene-recipes.md §9a): every drawing that a recipe by rule names, in
// its scene, to click on where the colours are wrong. "Export rejects" writes review/rejects.json when
// the page is served by `pnpm --filter recipes review`, or downloads it when opened as a file.
import { reviewClient } from "@autosketch/icons/review-client";
import { COLOURS, isColourName } from "@autosketch/shared";
import type { Card, Picture, Row } from "./colour-cards";
import { escape } from "./page";
import type { Rejects } from "./rejects";
import type { Source } from "./rules";
import { NO_CATEGORY } from "./tables";
import { SHRINK } from "./thumbnail";
import { CANVAS } from "./render";

export type ColoursPage = {
  cards: readonly Card[];
  /** The categories in their order. */
  categories: readonly string[];
  /** The words that stay outlines because their drawings are in no category and have no colour. */
  none: readonly string[];
  /** Words with a recipe by hand, which goes first. */
  byHand: ReadonlySet<string>;
  /** review/rejects.json when the page was made. */
  rejects: Rejects;
  generatedAt: Date;
};

/** How the page keeps and writes its list: `state.colours` and `state.scenes`. */
export const CLIENT = {
  keys: ["colours", "scenes"],
  draft: "autosketch-colour-review-draft",
  file: "rejects.json",
  folder: "scripts/recipes/review",
  command: "pnpm --filter recipes review",
} as const;

/** What the page can show only, and what a card must have for it. */
const FILTERS = {
  two: ["pictures of two things", ({ twoMeanings }: Card) => twoMeanings],
  elsewhere: ["a picture from another category", ({ elsewhere }: Card) => elsewhere.length > 0],
  pair: [
    "two colours",
    ({ rows }: Card) => rows.some((row) => row.fillable && row.colours.length > 1),
  ],
  white: [
    "white, because no colour is obvious",
    ({ rows }: Card) => rows.some(({ source }) => source === "white"),
  ],
  usual: [
    "the category's usual colour",
    ({ rows }: Card) => rows.some(({ source }) => source === "category"),
  ],
} as const satisfies Record<string, readonly [string, (card: Card) => boolean]>;

const SOURCES: Record<Source, string> = {
  drawing: "",
  word: "the word's",
  category: "usual here",
  white: "no obvious colour",
};

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

export function coloursPage(page: ColoursPage): string {
  const { cards, none, rejects, byHand } = page;
  const pictures = cards.reduce((sum, { rows }) => sum + picturesOf(rows), 0);
  const words = cards.reduce((sum, card) => sum + card.words.length, 0);
  const inCategory = page.categories
    .map((name) => ({ name, cards: cards.filter(({ category }) => category === name) }))
    .filter((one) => one.cards.length > 0);
  const options = Object.entries(FILTERS).map(
    ([name, [label, has]]) =>
      `<option value="${name}">${escape(label)} (${cards.filter(has).length})</option>`,
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>AutoSketch: colour review</title>
<style>${STYLE}</style>
</head>
<body>
<header class="intro">
  <h1>Colour review</h1>
  <p><b>Click a picture whose colours are wrong.</b> Click the <b>colour</b> above the pictures if it is
  wrong for all of them, or the <b>scene</b> if the surroundings don't fit. Click again to undo. Then
  press <b>Export rejects</b>.</p>
  <details><summary class="meta">About this page</summary>
  <p class="meta">${plural(words, "word")} on ${plural(cards.length, "card")} with ${plural(pictures, "picture")}, by category. Words with the same
  drawings share a card. The colours and the scene belong to the drawing: where a word has pictures of two
  things, each has its own row. A word that borrows another word's picture has a scene of its own and the
  picture's colours: a starfish, drawn as a star, is in the sea. Every picture is what the game would show,
  drawn from the recipe.</p>
  <p class="meta"><b>Without its colours</b> a drawing gets the category's usual ones (skin for people, yellow
  for faces), else white. White rejected too: it stays today's outline, until it gets another colour.
  <b>Without its scene</b> it stands on white. The row says which it is.</p>
  <p class="meta">What you reject stays rejected: the same colours never come back for that drawing. Other
  colours may be tried, and then they are on this page again.</p>
  <p class="meta">Of a Quick, Draw! word's doodles, up to 8 that have something to colour get a recipe, and
  the others stay outlines. <b>By hand</b>: the word also has a recipe written by hand, which goes first;
  those are on their own pages (<code>pnpm --filter recipes preview</code>).</p>
  <p class="meta">Not here, because they stay outlines: ${escape(none.join(", "))}.</p>
  <p class="meta">Made ${page.generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC by <code>pnpm --filter recipes colours</code>.
  Drawings: Quick, Draw! by Google (CC BY 4.0) and the icon sets in the README.</p>
  </details>
</header>
<div class="top">
  <div class="bar">
    <button type="button" id="export">Export rejects</button>
    <button type="button" id="discard" hidden>Discard unsaved changes</button>
    <input type="search" id="search" placeholder="Find a word" aria-label="Find a word">
    <label>Category <select id="category">
      <option value="">all</option>
      ${inCategory.map((one) => `<option value="${one.name}">${one.name} (${one.cards.length})</option>`).join("")}
    </select></label>
    <label>Show <select id="show">
      <option value="">everything (${cards.length} cards)</option>
      ${options.join("\n      ")}
      <option value="rejected">rejected</option>
    </select></label>
    <span id="status" role="status"></span>
  </div>
  <p class="meta" id="counts"></p>
</div>
<main>
${inCategory
  .map(
    (one) => `<section class="category" data-category="${one.name}">
<h2>${one.name}</h2>
<div class="cards">
${one.cards.map((card) => cardHtml(card, byHand)).join("\n")}
</div>
</section>`,
  )
  .join("\n")}
</main>
<script type="application/json" id="review-state">${json({ list: rejects })}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

const picturesOf = (rows: readonly Row[]) =>
  rows.reduce((sum, { pictures }) => sum + pictures.length, 0);

function cardHtml(card: Card, byHand: ReadonlySet<string>): string {
  const { words, rows, drawings, outlines, elsewhere } = card;
  const is = Object.entries(FILTERS).flatMap(([name, [, has]]) => (has(card) ? name : []));
  const hand = words.filter((word) => byHand.has(word));
  const notes = [
    drawings > picturesOf(rows) + outlines.length && `${picturesOf(rows)} of ${drawings} doodles`,
    outlines.length > 0 && `outline only: ${outlines.join(", ")}`,
    elsewhere.length > 0 && `picture from another category: ${elsewhere.join(", ")}`,
    hand.length > 0 && `by hand: ${hand.join(", ")}`,
  ].filter((note) => note !== false);
  return `<article class="card" data-words="${escape(words.join("|"))}" data-is="${is.join(" ")}">
<h3>${escape(words.join(", "))}${notes.map((note) => ` <small>${escape(note)}</small>`).join("")}</h3>
${rows.map((row) => rowHtml(row, words[0] ?? "")).join("\n")}
</article>`;
}

function rowHtml(row: Row, word: string): string {
  const { keys, category, colours, source, fillable, instead, pictures } = row;
  const chips = colours
    .map((name) =>
      isColourName(name) ? `<i style="background:rgb(${COLOURS[name].join()})"></i>` : "",
    )
    .join("");
  const from = fillable ? SOURCES[source] : "nothing to colour";
  const scene =
    category === NO_CATEGORY
      ? `<span class="tag">no scene</span>`
      : `<button type="button" class="scene" aria-pressed="false" title="Reject this scene for these pictures">${category}</button>`;
  return `<div class="row" data-keys="${escape(keys.join("|"))}" data-colours="${colours.join(" + ")}" data-scene="${category}" data-without-colours="${instead.colours}" data-without-scene="${instead.scene}" data-without-both="${instead.both}">
<p class="says"><button type="button" class="colours" aria-pressed="false" title="Reject these colours for all pictures of this row">${chips}${colours.join(" + ")}</button>${from === "" ? "" : `<span class="tag">${from}</span>`}${scene}<span class="then"></span></p>
<div class="pictures">${pictures.map((picture, i) => pictureHtml(picture, `${word}, ${i + 1}`)).join("")}</div>
</div>`;
}

const pictureHtml = ({ key, png, skipped }: Picture, alt: string) =>
  `<button type="button" class="picture" aria-pressed="false" data-key="${escape(key)}" title="${escape([key, skipped].filter(Boolean).join("\n"))}"><img alt="${escape(alt)}" width="${CANVAS.width / SHRINK}" height="${CANVAS.height / SHRINK}" loading="lazy" decoding="async" src="data:image/png;base64,${png}"></button>`;

/** JSON for a <script type="application/json"> element: `<` escaped so nothing can close it. */
const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

const STYLE = `
  :root { color-scheme: light; }
  body { font: 14px/1.4 system-ui, sans-serif; margin: 0; color: #111; background: #fff; }
  .intro { padding: 12px 24px 0; }
  .top { position: sticky; top: 0; z-index: 1; background: #fff; border-bottom: 1px solid #ddd; padding: 4px 24px 2px; }
  main { padding: 0 24px 40px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  h2 { margin: 22px 0 8px; font-size: 18px; text-transform: capitalize; }
  h3 { margin: 0 0 4px; font-size: 14px; line-height: 1.25; }
  h3 small { font-weight: normal; color: #666; margin-left: 4px; }
  p { margin: 0 0 6px; max-width: 1100px; }
  .meta { color: #555; }
  .bar { display: flex; gap: 8px 12px; align-items: center; flex-wrap: wrap; margin: 6px 0; }
  .bar button, .bar input, .bar select { font: inherit; padding: 4px 10px; }
  #export { background: #15803d; color: #fff; border: 0; border-radius: 4px; }
  #status { color: #555; }
  .cards { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-start; }
  .card { border: 1px solid #ddd; border-radius: 6px; padding: 6px; box-sizing: border-box; max-width: 100%; }
  .category { content-visibility: auto; contain-intrinsic-size: auto 2400px; }
  .row + .row { margin-top: 8px; border-top: 1px dashed #ccc; padding-top: 6px; }
  .says { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; margin: 0 0 4px; font-size: 12px; max-width: 660px; }
  .says button { font: inherit; display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border: 1px solid #bbb; border-radius: 10px; background: #f8f8f8; color: inherit; cursor: pointer; }
  .says i { width: 11px; height: 11px; border-radius: 50%; border: 1px solid #0006; }
  .tag, .then { color: #666; }
  .pictures { display: flex; flex-wrap: wrap; gap: 4px; max-width: 664px; }
  .picture { position: relative; padding: 0; border: 2px solid transparent; border-radius: 5px; background: none; cursor: pointer; }
  .picture img { display: block; width: 158px; height: auto; border-radius: 3px; }
  .picture:hover, .says button:hover { border-color: #888; }
  .picture[aria-pressed="true"] { border: 2px dashed #dc2626; }
  .picture[aria-pressed="true"] img { opacity: .3; }
  .picture[aria-pressed="true"]::after { content: "colours rejected"; position: absolute; inset: auto 4px 4px auto; background: #dc2626; color: #fff; font: bold 11px system-ui, sans-serif; padding: 0 5px; border-radius: 3px; }
  .says button[aria-pressed="true"] { background: #dc2626; border-color: #dc2626; color: #fff; text-decoration: line-through; }
  .then { color: #b91c1c; }
  @media (max-width: 760px) {
    main, .intro, .top { padding-left: 10px; padding-right: 10px; }
    .picture img { width: 130px; }
  }
`;

/** The page's script: plain browser JavaScript, so it runs from a file:// URL too. */
const SCRIPT = `
"use strict";
const initial = JSON.parse(document.getElementById("review-state").textContent);
${reviewClient(CLIENT)}
const cards = [...document.querySelectorAll(".card")];
const rows = [...document.querySelectorAll(".row")];
const keysOf = (row) => row.dataset.keys.split("|");
/** The list's entries for what a row says: one for each of its keys. */
const colourEntries = (row) => keysOf(row).map((key) => key + " = " + row.dataset.colours);
const sceneEntries = (row) => keysOf(row).map((key) => key + " = " + row.dataset.scene);
const all = (set, entries) => entries.every((entry) => set.has(entry));

function renderRow(row) {
  const colours = all(state.colours, colourEntries(row));
  const scene = all(state.scenes, sceneEntries(row));
  let some = false;
  for (const picture of row.querySelectorAll(".picture")) {
    const rejected = colours || state.colours.has(picture.dataset.key + " = " + row.dataset.colours);
    picture.setAttribute("aria-pressed", String(rejected));
    if (rejected) some = true;
  }
  row.querySelector(".colours").setAttribute("aria-pressed", String(colours));
  const button = row.querySelector(".scene");
  if (button !== null) button.setAttribute("aria-pressed", String(scene));
  row.querySelector(".then").textContent =
    colours && scene ? "→ " + row.dataset.withoutBoth :
    scene ? "→ " + row.dataset.withoutScene :
    colours ? "→ " + row.dataset.withoutColours :
    some ? "→ those " + row.dataset.withoutColours : "";
  row.classList.toggle("rejected", some || scene);
}
function render() {
  for (const row of rows) renderRow(row);
  const count = (n, what) => n + " " + what + (n === 1 ? "" : "s");
  document.getElementById("counts").textContent =
    count(state.colours.size, "colour") + " and " + count(state.scenes.size, "scene") + " rejected" +
    (unsaved() ? " (not exported yet)" : "") + ".";
  filter();
  saveDraft();
}
function filter() {
  const query = document.getElementById("search").value.trim().toLowerCase();
  const show = document.getElementById("show").value;
  const category = document.getElementById("category").value;
  for (const section of document.querySelectorAll(".category")) {
    let any = false;
    for (const card of section.querySelectorAll(".card")) {
      const shown =
        (category === "" || section.dataset.category === category) &&
        (show === "" || (show === "rejected" ? card.querySelector(".row.rejected") !== null : card.dataset.is.split(" ").includes(show))) &&
        card.dataset.words.includes(query);
      card.hidden = !shown;
      if (shown) any = true;
    }
    section.hidden = !any;
  }
}
/** Rejects the entries, or takes them all back if they are all rejected. */
function toggleAll(set, entries) {
  const undo = all(set, entries);
  for (const entry of entries) {
    if (undo) set.delete(entry);
    else set.add(entry);
  }
  render();
}
document.addEventListener("click", (event) => {
  const row = event.target.closest(".row");
  if (row === null) return;
  if (event.target.closest(".scene") !== null) return toggleAll(state.scenes, sceneEntries(row));
  const picture = event.target.closest(".picture");
  const own = picture === null ? [] : [picture.dataset.key + " = " + row.dataset.colours];
  // A doodle that is rejected with its whole row comes back with it.
  if (picture !== null && (all(state.colours, own) || !all(state.colours, colourEntries(row)))) {
    return toggleAll(state.colours, own);
  }
  if (picture !== null || event.target.closest(".colours") !== null) {
    return toggleAll(state.colours, colourEntries(row));
  }
});
for (const id of ["search", "show", "category"]) document.getElementById(id).addEventListener("input", filter);
start();
`;
