// The review page (docs/specs/08-icon-source.md §8): every list word that icons draw or could draw
// after the automatic filter, matched as the API matches it, with its icons in the order the
// resolver falls through them (each set's under the word's key, then under its singular or plural,
// then under its alias's target), as AutoSketch would draw them, next to the originals; and the
// words a Quick, Draw! alias draws. Click an icon to reject it (the next one in line is used
// instead), or reject the word itself, for good; "Export rejects" writes review/deny.json when the
// page is served by `pnpm --filter icons review`, or downloads it when opened as a file.
import type { Stroke } from "@autosketch/shared";
import type { DenyList } from "./deny";
import type { IconVia } from "./match";
import { checkTagLogic, TAG_LOGIC } from "./review-tags";
import { SAMPLE_LOGIC } from "./sample";
import type { Paint } from "./svg-body";

export type ReviewCandidate = {
  /** `<set>:<icon>`, as review/deny.json's `icons` holds it. */
  id: string;
  setName: string;
  licence: string;
  /** The original icon, for reference. */
  body: string;
  viewBox: { width: number; height: number };
  strokes: Stroke[];
  points: number;
  paint: Paint;
  via: IconVia;
  /** The key it is under: the word's key, its singular or plural, or its alias's target. */
  name: string;
};

export type ReviewWord = {
  word: string;
  /** The normalized word, as review/deny.json's `words` holds it. */
  key: string;
  /** The words whose reject leaves it without a drawing (`rejectForms`), itself first. */
  blockedBy: string[];
  /** The Quick, Draw! category rule 5 gives the word once its icons are rejected (spec 08 §2). */
  beats: string | null;
  /** What the API's data draws the word with now, or null (T8.12): coverage.ts's `Answer`. */
  ships: string | null;
  /** What an alias maps the word to: an icon key, or a Quick, Draw! category; or null. */
  alias: string | null;
  /**
   * Against the last release: a word it didn't draw, another first picture, or more pictures for
   * "Draw another"; null for neither.
   */
  change: "new" | "first" | "more" | null;
  /** The icons the review decides on, in the order the resolver falls through them. */
  candidates: ReviewCandidate[];
  /** `drawingDistance` between candidates i and j < i, at [i][j]. */
  distances: number[][];
  /** For a word a Quick, Draw! alias draws: some of the category's drawings. Else empty. */
  samples: readonly (readonly Stroke[])[];
  /** Icons the automatic filter dropped, and why. */
  excluded: { candidate: ReviewCandidate; reason: string }[];
};

export type ReviewPage = {
  generatedAt: Date;
  /** The last release, which `ReviewWord.change` compares with: "v1.1". */
  release: string;
  words: ReviewWord[];
  /** Words icons drew before the automatic filter and don't after it: shown, not reviewable. */
  dropped: ReviewWord[];
  /** review/deny.json when the page was made. */
  deny: DenyList;
  /**
   * For the live coverage line: the list's size, and how many of its words are drawable without
   * the page's words (Quick, Draw! rules 1–4, and rule 5 words with no icon to review). Null when
   * the page shows only some of the words (src/sample.ts), so no coverage line is shown.
   */
  coverage: { listSize: number; drawableElsewhere: number } | null;
  /** A random sample of the new words: how many there are, and the seed. Null for any other page. */
  sample: { of: number; seed: number } | null;
  /** Where pictures come from, by the first part of `ReviewWord.ships`: the sets' names. */
  sources: Record<string, string>;
  /** HTML-free lines describing the run (sets, filter), shown at the top. */
  notes: string[];
  /** Per set, the categories the filter drops: name → icons dropped among the review's candidates. */
  categoryTable: { prefix: string; categories: { name: string; count: number }[] }[];
};

/**
 * The line width in the 256 box that matches the game: the drawing fills 76% of a 600 px high
 * canvas (fitStrokes' 12% margin), so 255 units ≈ 456 px, and the auto brush is 10 px (spec 03 §4).
 */
export const GAME_LINE_WIDTH = (10 * 255) / (600 * 0.76);

/** Moves at Fast (13 ms each), 30 ms after each stroke, 500 ms overhead (spec 03 §3). */
export function fastDrawMs(strokes: readonly Stroke[]): number {
  return 500 + strokes.reduce((ms, [xs]) => ms + Math.max(0, xs.length - 1) * 13 + 30, 0);
}

/** Every picture once, at the top of the page: cards show it with `<use>`. */
class Pictures {
  private readonly ids = new Map<string, string>();
  readonly defs: string[] = [];

  /** The element id of the picture under `key`, made on first use. */
  id(key: string, make: (id: string) => string): string {
    let id = this.ids.get(key);
    if (id === undefined) {
      id = `p${this.ids.size}`;
      this.ids.set(key, id);
      this.defs.push(make(id));
    }
    return id;
  }
}

export function renderReviewPage(page: ReviewPage): string {
  checkTagLogic();
  const state = {
    deny: page.deny,
    coverage: page.coverage,
    sample: page.sample,
    sources: page.sources,
  };
  const pictures = new Pictures();
  const words = page.words.map((w) => renderWord(w, true, pictures)).join("\n");
  const dropped = page.dropped.map((w) => renderWord(w, false, pictures)).join("\n");
  const count = (change: ReviewWord["change"]) =>
    page.words.filter((w) => w.change === change).length;
  const release = esc(page.release);
  const whole = page.coverage !== null;
  const newFirst = whole && count("new") > 0;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>AutoSketch: icon review</title>
<style>${STYLE}</style>
</head>
<body>
<svg class="defs" aria-hidden="true"><defs>${pictures.defs.join("")}</defs></svg>
<header class="intro">
  <h1>Icon review</h1>
  ${
    page.sample === null
      ? ""
      : `<p>A sample: ${page.words.length} of the ${page.sample.of} words that are new since ${release}, picked at random (seed ${page.sample.seed}).</p>`
  }
  <p><b>Click a picture that doesn't look like its word.</b> The next one in line takes over, or the
  word is left without a drawing. <b>✕</b> rejects the word itself, for good: nothing draws it or its
  plural, whatever is added later. Click again to undo. Then press <b>Export rejects</b>.</p>
  <details><summary class="meta">About this page</summary>
  <p class="meta">Generated ${esc(page.generatedAt.toISOString())}. ${page.words.length} words of the
  skribbl.io list that icons or an alias draw, or would draw with a reject undone, matched as the API
  matches them. Each card is one icon for the word: the drawing as AutoSketch would send it (its
  polylines, at about the game's line width) and, in the full view, the original icon. Cards are in
  the order the API tries them: each set's icon under the word, then under its singular or plural
  (tagged "plural"), then under its alias's target.</p>
  <p class="meta"><b>used</b> (the big picture): what a turn starts with. <b>another 1, 2…</b>
  (+1, +2…): what "Draw another" gives next. <b>looks like…</b>: too close to one of those, so never
  drawn; not in the compact view. A click on an icon of
  the word's own name rejects that icon everywhere; the word can still get another one. A word marked
  "→" borrows the picture of another word, so a click there rejects the word, not the picture.
  <b>Reject word</b> (✕) rejects the word. Yellow cards come from fill-based sets: every line is
  traced along both of its edges.</p>
  ${page.notes.map((n) => `<p class="meta">${esc(n)}</p>`).join("\n  ")}
  </details>
</header>
<div class="top">
  <div class="bar">
    <button type="button" id="export">Export rejects</button>
    <button type="button" id="discard" hidden>Discard unsaved changes</button>
    <input type="search" id="search" placeholder="Find a word" aria-label="Find a word">
    <label>Show <select id="show">${
      whole
        ? `
      <option value="new"${newFirst ? " selected" : ""}>new since ${release} (${count("new")})</option>
      <option value="first">another first picture than in ${release} (${count("first")})</option>
      <option value="more">more pictures than in ${release}, for "Draw another" (${count("more")})</option>`
        : ""
    }
      <option value="all"${newFirst ? "" : " selected"}>all words (${page.words.length})</option>
      <option value="drawn">words still drawn</option>
      <option value="rejected">rejected or without a drawing</option>
    </select></label>
    <label><input type="checkbox" id="compact" checked> Compact</label>
    <span id="status" role="status"></span>
  </div>
  <p class="meta" id="counts"></p>
</div>
<main class="compact">
${words}
</main>
${
  whole
    ? `<details class="dropped">
<summary>Dropped by the automatic filter: ${page.dropped.length} words (view only)</summary>
<p class="meta">Every icon these words had is in a symbolic category or has lettering. Categories
dropped, per set, with the number of this list's candidate icons each one removed:</p>
${page.categoryTable.map(renderCategoryLine).join("\n")}
${dropped}
</details>`
    : ""
}
<script type="application/json" id="review-state">${json(state)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

function renderWord(word: ReviewWord, reviewable: boolean, pictures: Pictures): string {
  const alias = word.alias === null ? "" : ` <span class="alias">→ ${esc(word.alias)}</span>`;
  const beats =
    word.beats === null
      ? ""
      : ` <span class="beats">instead of Quick, Draw!'s "${esc(word.beats)}"</span>`;
  const head = reviewable
    ? `<button type="button" class="reject-word" aria-pressed="false">Reject word</button> <span class="state"></span>`
    : "";
  const excluded =
    word.excluded.length === 0
      ? ""
      : reviewable
        ? `<p class="auto">Dropped automatically: ${word.excluded.map((e) => `${esc(e.candidate.id)} (${esc(e.reason)})`).join("; ")}</p>`
        : `<div class="row">${word.excluded.map((e) => renderCard(e.candidate, e.reason, pictures)).join("")}</div>`;
  const attributes = [
    ["key", word.key],
    ["word", word.word.toLowerCase()],
    ["blocked-by", word.blockedBy.length < 2 ? null : word.blockedBy.join(",")],
    ["beats", word.beats],
    ["ships", word.ships],
    ["change", word.change],
    ["distances", word.distances.length < 2 ? null : distanceText(word.distances)],
  ]
    .filter(([, value]) => value !== null)
    .map(([name, value]) => ` data-${name}="${esc(value ?? "")}"`)
    .join("");
  const cards =
    word.samples.length > 0
      ? renderSamples(word, pictures)
      : word.candidates.map((c) => renderCard(c, null, pictures)).join("");
  return `<section class="word"${attributes}>
<h2>${esc(word.word)}${alias}${beats} ${head}</h2>
${reviewable ? `<div class="row">${cards}</div>` : ""}
${excluded}
</section>`;
}

/**
 * The distances row by row, "12.345,8.1;…". Rounded down, so one below the limit for near-copies
 * stays below it.
 */
function distanceText(distances: readonly (readonly number[])[]): string {
  return distances
    .slice(1)
    .map((row) => row.map((d) => Math.floor(d * 1000) / 1000).join(","))
    .join(";");
}

/** A word a Quick, Draw! alias draws: some of the category's drawings, on one card. */
function renderSamples(word: ReviewWord, pictures: Pictures): string {
  const drawings = word.samples
    .map((strokes, i) => renderDrawing(`quickdraw:${word.alias}:${i}`, strokes, pictures))
    .join("");
  return `<button type="button" class="cand samples" data-via="alias"><span class="pair">${drawings}</span><span class="cap">Quick, Draw!'s <b>${esc(word.alias ?? "")}</b>: a random one is drawn each time.</span><span class="badge"></span></button>`;
}

/** The strokes as AutoSketch would draw them. */
function renderDrawing(key: string, strokes: readonly Stroke[], pictures: Pictures): string {
  const id = pictures.id(key, (name) => {
    const lines = strokes
      .map(([xs, ys]) =>
        xs.length === 1
          ? `<circle cx="${xs[0]}" cy="${ys[0]}" r="${(GAME_LINE_WIDTH / 2).toFixed(2)}" fill="#000"/>`
          : `<polyline points="${xs.map((x, i) => `${x},${ys[i] ?? 0}`).join(" ")}"/>`,
      )
      .join("");
    return `<g id="${name}" fill="none" stroke="#000" stroke-width="${GAME_LINE_WIDTH.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${lines}</g>`;
  });
  const pad = 20;
  return `<svg class="drawn" viewBox="${-pad} ${-pad} ${255 + 2 * pad} ${255 + 2 * pad}" aria-hidden="true"><use href="#${id}"/></svg>`;
}

/** A reviewable card is a button (`reason` null); a dropped one is a plain figure. */
function renderCard(card: ReviewCandidate, reason: string | null, pictures: Pictures): string {
  const drawn = renderDrawing(card.id, card.strokes, pictures);
  const body = pictures.id(`original ${card.id}`, (id) => `<g id="${id}">${card.body}</g>`);
  const original = `<svg class="orig" viewBox="0 0 ${card.viewBox.width} ${card.viewBox.height}" aria-hidden="true"><use href="#${body}"/></svg>`;
  const seconds = (fastDrawMs(card.strokes) / 1000).toFixed(1);
  const form =
    card.via === "exact" ? "" : ` <span class="tag">${card.via}: ${esc(card.name)}</span>`;
  const caption = `<span class="cap"><b>${esc(card.id)}</b> <span class="tag ${card.paint}">${card.paint === "fill" ? "fill outline" : "stroke"}</span>${form}<br>${card.strokes.length} strokes · ${card.points} pts · ${seconds} s at Fast<br>${esc(card.setName)} · ${esc(card.licence)}${reason === null ? "" : `<br><span class="why">${esc(reason)}</span>`}</span>`;
  const inner = `<span class="pair">${drawn}${original}</span>${caption}`;
  return reason === null
    ? `<button type="button" class="cand ${card.paint}" data-id="${esc(card.id)}" data-via="${card.via}">${inner}<span class="badge"></span></button>`
    : `<span class="cand dropped-card ${card.paint}">${inner}</span>`;
}

function renderCategoryLine({ prefix, categories }: ReviewPage["categoryTable"][number]): string {
  const items = categories.map((c) => `${esc(c.name)} (${c.count})`).join(", ");
  return `<p class="meta"><b>${esc(prefix)}:</b> ${items}</p>`;
}

function esc(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

/** JSON for a <script type="application/json"> element: `<` escaped so nothing can close it. */
export function json(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

const STYLE = `
  body { font: 14px/1.4 system-ui, sans-serif; margin: 0; color: #111; background: #fff; }
  .intro { padding: 12px 24px 0; }
  .top { position: sticky; top: 0; z-index: 1; background: #fff; border-bottom: 1px solid #ddd; padding: 4px 24px 2px; }
  main, .dropped { padding: 0 24px 24px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  h2 { margin: 22px 0 6px; font-size: 17px; display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
  .meta { color: #555; margin: 0 0 6px; max-width: 1100px; }
  .bar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 6px 0; }
  .bar button { font: inherit; padding: 4px 12px; }
  #export { background: #16a34a; color: #fff; border: 0; border-radius: 4px; }
  #status { color: #555; }
  .beats { font-size: 13px; font-weight: normal; color: #555; }
  .state { font-size: 13px; font-weight: normal; color: #555; }
  .reject-word { font: 13px system-ui, sans-serif; }
  .reject-word[aria-pressed="true"] { background: #dc2626; color: #fff; border: 0; border-radius: 3px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; }
  .cand { position: relative; display: block; text-align: left; font: inherit; color: inherit; cursor: pointer;
    margin: 0; border: 2px solid #ddd; border-radius: 6px; padding: 8px; width: 236px; background: #fff; }
  .cand.fill { background: #fffbea; border-color: #f0d97a; }
  .cand.used { border-color: #16a34a; box-shadow: 0 0 0 2px #16a34a; }
  .cand.rejected { opacity: .45; border-color: #dc2626; border-style: dashed; }
  .cand.rejected .drawn { background: repeating-linear-gradient(45deg, #fff, #fff 8px, #fde2e2 8px, #fde2e2 16px); }
  .dropped-card { cursor: default; opacity: .8; }
  .badge { position: absolute; top: 6px; right: 6px; font-size: 11px; font-weight: bold; padding: 0 5px; border-radius: 3px; }
  .cand.used .badge { background: #16a34a; color: #fff; }
  .cand.another .badge { background: #2563eb; color: #fff; }
  .cand.alike .badge, .cand.spare .badge { background: #e5e7eb; color: #555; }
  .cand.rejected .badge { background: #dc2626; color: #fff; }
  .pair { display: flex; gap: 6px; align-items: flex-start; }
  .drawn { width: 160px; height: 160px; background: #fff; border: 1px solid #eee; }
  .orig { width: 56px; height: 56px; color: #888; }
  .cap { display: block; font-size: 12px; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .tag { display: inline-block; padding: 0 4px; border-radius: 3px; background: #eee; }
  .tag.fill { background: #f7d774; }
  .why { color: #b91c1c; }
  .auto { font-size: 12px; color: #777; margin: 4px 0 0; }
  .defs { position: absolute; width: 0; height: 0; }
  .alias { font-size: 14px; font-weight: normal; color: #1d4ed8; }
  .samples { width: auto; }
  .samples .drawn { width: 110px; height: 110px; }
  .cand.alike, .cand.spare { opacity: .6; }
  .word { content-visibility: auto; contain-intrinsic-size: auto 300px; padding: 0 2px 3px; }
  main.compact { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; padding-top: 10px; }
  main.compact .word { position: relative; width: 158px; box-sizing: border-box; border: 1px solid #ddd; border-radius: 6px; padding: 5px; contain-intrinsic-size: auto 158px auto 210px; }
  main.compact .word-rejected, main.compact .no-icon { background: #fef2f2; border-color: #fca5a5; }
  main.compact h2 { margin: 0 0 4px; padding-right: 28px; min-height: 20px; font-size: 14px; line-height: 1.2; gap: 2px 5px; }
  main.compact .alias { font-size: 12px; }
  main.compact .beats, main.compact .state, main.compact .auto, main.compact .cap, main.compact .orig { display: none; }
  main.compact .other-rejected .state { display: inline; font-size: 11px; }
  main.compact .reject-word { position: absolute; top: 4px; right: 4px; font-size: 11px; padding: 0 5px; }
  main.compact .row { gap: 4px; }
  main.compact .cand { width: 71px; box-sizing: border-box; padding: 1px; border-width: 1px; }
  main.compact .cand .drawn { width: 100%; height: auto; border: 0; }
  main.compact .cand.used { width: 100%; order: -1; border-width: 2px; box-shadow: none; }
  main.compact .cand.used .badge { display: none; }
  main.compact .cand .badge { top: 1px; right: 1px; font-size: 9px; padding: 0 2px; }
  main.compact .cand.alike, main.compact .cand.spare { display: none; }
  main.compact .samples { width: 100%; }
  main.compact .samples .pair { flex-wrap: wrap; gap: 2px; }
  main.compact .samples .drawn { width: 44px; }
  .word.word-rejected h2, .word.no-icon h2 { color: #b91c1c; }
  .dropped summary { font-size: 16px; font-weight: bold; margin: 28px 0 8px; cursor: pointer; }
`;

/**
 * The page's merge rules, plain JavaScript embedded in the page and tested on their own
 * (review-page.test.ts). Lists are `{ words, icons }` of string arrays.
 * - `mergeChanges(current, base, state)`: the changes from `base` to `state` (rejects added,
 *   rejects undone) applied to `current`, the newer list someone else saved. Sorted arrays.
 * - `restoreDraft(text, current)`: a saved draft's changes applied to the current list. A draft from
 *   before drafts kept their base only adds its rejects, so it can never undo newer ones.
 */
export const REVIEW_LOGIC = `
function mergeChanges(current, base, state) {
  const merged = {};
  for (const key of ["words", "icons"]) {
    const was = new Set(base[key]);
    const now = new Set(state[key]);
    const out = new Set(current[key]);
    for (const value of now) if (!was.has(value)) out.add(value);
    for (const value of was) if (!now.has(value)) out.delete(value);
    merged[key] = [...out].sort();
  }
  return merged;
}
function restoreDraft(text, current) {
  const draft = JSON.parse(text);
  const isList = (list) =>
    list !== null && typeof list === "object" &&
    ["words", "icons"].every((key) => Array.isArray(list[key]) && list[key].every((v) => typeof v === "string"));
  if (draft !== null && draft.version === 2 && isList(draft.base) && isList(draft.state)) {
    return mergeChanges(current, draft.base, draft.state);
  }
  if (isList(draft)) return mergeChanges(current, { words: [], icons: [] }, draft);
  throw new Error("not a draft");
}
`;

/** The page's script: plain browser JavaScript, so it runs from a file:// URL too. */
const SCRIPT = `
"use strict";
${REVIEW_LOGIC}
${TAG_LOGIC}
${SAMPLE_LOGIC}
const initial = JSON.parse(document.getElementById("review-state").textContent);
const DRAFT = "autosketch-icon-review-draft";
const served = location.protocol === "http:" || location.protocol === "https:";
let base = { words: initial.deny.words, icons: initial.deny.icons };
/** The served file's revision (its ETag) that base came from; null when not served. */
let revision = null;
let state = { words: new Set(base.words), icons: new Set(base.icons) };
const sections = [...document.querySelectorAll("main .word")];
const statusEl = document.getElementById("status");
const compact = document.getElementById("compact");

function snapshot() {
  return { words: [...state.words].sort(), icons: [...state.icons].sort() };
}
function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function sortedBase() {
  return { words: [...base.words].sort(), icons: [...base.icons].sort() };
}
function unsaved() {
  return !same(snapshot(), sortedBase());
}
function setState(list) {
  state = { words: new Set(list.words), icons: new Set(list.icons) };
}
function saveDraft() {
  // The draft keeps the list it started from, so it can be merged with a newer one later.
  if (unsaved()) localStorage.setItem(DRAFT, JSON.stringify({ version: 2, base: sortedBase(), state: snapshot() }));
  else localStorage.removeItem(DRAFT);
  document.getElementById("discard").hidden = !unsaved();
}
function atLeastOne(n, d, k) {
  let none = 1;
  for (let i = 0; i < k; i++) none *= Math.max(0, n - d - i) / (n - i);
  return 1 - none;
}
/** A word's cards as cardTags takes them, and the distances between them. */
function tagsOf(section, cards) {
  const rows = (section.dataset.distances || "").split(";").map((row) => row.split(",").map(Number));
  const distance = (i, j) => rows[Math.max(i, j) - 1][Math.min(i, j)];
  return cardTags(
    cards.map((card) => ({ alias: card.dataset.via === "alias", rejected: state.icons.has(card.dataset.id) })),
    distance,
    differenceOrder,
  );
}
/** The words whose reject leaves this one without a drawing, itself first. */
function blockedBy(section) {
  return (section.dataset.blockedBy ?? section.dataset.key).split(",");
}
function renderWord(section) {
  const wordRejected = state.words.has(section.dataset.key);
  const blocker = blockedBy(section).find((word) => state.words.has(word));
  const blocked = blocker !== undefined;
  const cards = [...section.querySelectorAll(".cand[data-id]")];
  const tags = tagsOf(section, cards);
  let used = null;
  cards.forEach((card, i) => {
    const rejected = tags[i].tag === "rejected";
    // A rejected word draws nothing, whatever its icons are.
    const tag = blocked && !rejected ? "none" : tags[i].tag;
    if (tag === "used") used = card.dataset.id;
    for (const name of ["used", "another", "alike", "spare", "rejected"]) card.classList.toggle(name, tag === name);
    card.querySelector(".badge").textContent =
      tag === "another" ? (compact.checked ? "+" : "another ") + tags[i].number :
      tag === "alike" ? "looks like " + cards[tags[i].like].dataset.id :
      tag === "spare" ? "not needed" : tag === "none" ? "" : tag;
    card.setAttribute("aria-pressed", String(rejected));
    card.title = card.dataset.via === "alias" ? "Click to reject the word " + section.dataset.word
      : (rejected ? "Click to restore " : "Click to reject ") + card.dataset.id;
  });
  const samples = section.querySelector(".samples");
  if (samples !== null) {
    if (!blocked) used = "a Quick, Draw! drawing";
    samples.classList.toggle("used", !blocked);
    samples.classList.toggle("rejected", blocked);
    samples.querySelector(".badge").textContent = blocked ? "rejected" : "used";
    samples.title = "Click to reject the word " + section.dataset.word;
  }
  const button = section.querySelector(".reject-word");
  button.setAttribute("aria-pressed", String(wordRejected));
  button.textContent = wordRejected ? "undo" : compact.checked ? "✕" : "Reject word";
  button.title = wordRejected ? "Give the word its drawings back" : "Reject the word for good: nothing draws it or its plural";
  section.classList.toggle("word-rejected", blocked);
  section.classList.toggle("other-rejected", blocked && !wordRejected);
  section.classList.toggle("no-icon", used === null);
  section.querySelector(".state").textContent =
    wordRejected ? "no drawing: word rejected" :
    blocked ? 'no drawing: "' + blocker + '" is rejected' :
    used === null ? "no icon left" : "draws " + used;
}
function render() {
  let drawn = 0;
  let drawable = 0;
  for (const section of sections) {
    renderWord(section);
    const left = !section.classList.contains("no-icon");
    if (left) drawn++;
    // Without its icons a word goes back to rule 5, but a rejected word to nothing.
    if (left || (section.dataset.beats !== undefined && !section.classList.contains("word-rejected"))) drawable++;
  }
  const count = (n, what) => n + " " + what + (n === 1 ? "" : "s");
  let text = drawn + " of the page's " + sections.length + " words still drawn; " +
    count(state.icons.size, "icon") + " and " + count(state.words.size, "word") + " rejected" +
    (unsaved() ? " (not exported yet)" : "") + ".";
  if (initial.sample !== null) {
    const words = sections.map((section) =>
      sampledWord({ ships: section.dataset.ships ?? "", blockedBy: blockedBy(section) }, state, initial.sources));
    text = "This sample: " + sampleTally(words) + (unsaved() ? " Not exported yet." : "");
  }
  if (initial.coverage !== null) {
    const n = initial.coverage.listSize;
    const d = initial.coverage.drawableElsewhere + drawable;
    text += " Drawable list words, Quick, Draw! included: " + d + " of " + n + " (" +
      (100 * d / n).toFixed(1) + "%); at least 1 of 3 offered drawable: " +
      (100 * atLeastOne(n, d, 3)).toFixed(1) + "%.";
  }
  document.getElementById("counts").textContent = text;
  document.querySelector("main").classList.toggle("compact", compact.checked);
  filter();
  saveDraft();
}
function filter() {
  const query = document.getElementById("search").value.trim().toLowerCase();
  const show = document.getElementById("show").value;
  for (const section of sections) {
    const noIcon = section.classList.contains("no-icon");
    const shown = show === "all" || (show === "drawn" ? !noIcon : show === "rejected" ? noIcon : section.dataset.change === show);
    section.hidden = !(shown && section.dataset.word.includes(query));
  }
}
function toggle(set, value) {
  if (set.has(value)) set.delete(value);
  else set.add(value);
  render();
}
function format(list) {
  const block = (items) => items.length === 0 ? "[]" :
    "[\\n" + items.map((i) => "    " + JSON.stringify(i)).join(",\\n") + "\\n  ]";
  return '{\\n  "version": 1,\\n  "words": ' + block(list.words) + ',\\n  "icons": ' + block(list.icons) + "\\n}\\n";
}
async function exportRejects() {
  const list = { version: 1, ...snapshot() };
  const text = format(list);
  if (served) {
    statusEl.textContent = "Saving…";
    try {
      const headers = { "Content-Type": "application/json" };
      if (revision !== null) headers["If-Match"] = revision;
      const response = await fetch("/api/deny", { method: "POST", headers, body: text });
      const reply = await response.json();
      if (response.status === 412) {
        // Saved by someone else since this page loaded: keep their list, apply ours on top.
        const merged = mergeChanges(reply.list, base, snapshot());
        base = { words: reply.list.words, icons: reply.list.icons };
        revision = response.headers.get("ETag");
        setState(merged);
        statusEl.textContent = "Not saved: deny.json changed since this page loaded (another tab, or an edit). " +
          "Your changes are now merged with it: check them, then Export again.";
        render();
        return;
      }
      if (!response.ok) throw new Error(reply.error || "HTTP " + response.status);
      base = { words: list.words, icons: list.icons };
      revision = response.headers.get("ETag");
      statusEl.textContent = "Saved " + reply.file + " (" + reply.words + " words, " + reply.icons + " icons) at " + new Date().toLocaleTimeString();
      render();
    } catch (error) {
      statusEl.textContent = "Not saved: " + error.message;
    }
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = "deny.json";
  link.click();
  statusEl.textContent = "Downloaded deny.json: move it to scripts/icons/review/deny.json (pnpm --filter icons review saves it there directly).";
}
document.addEventListener("click", (event) => {
  const card = event.target.closest("main .cand");
  // An alias borrows its picture from another word, where it is right: there, reject the word.
  if (card !== null && card.dataset.via !== "alias") return toggle(state.icons, card.dataset.id);
  const word = card ?? event.target.closest(".reject-word");
  if (word !== null) return toggle(state.words, word.closest(".word").dataset.key);
});
document.getElementById("export").addEventListener("click", exportRejects);
document.getElementById("discard").addEventListener("click", () => {
  setState(base);
  statusEl.textContent = "Unsaved changes discarded.";
  render();
});
document.getElementById("search").addEventListener("input", filter);
document.getElementById("show").addEventListener("change", filter);
compact.addEventListener("change", render);
window.addEventListener("beforeunload", (event) => {
  if (unsaved()) event.preventDefault();
});
async function start() {
  if (served) {
    try {
      const response = await fetch("/api/deny");
      if (response.ok) {
        const file = await response.json();
        base = { words: file.words, icons: file.icons };
        revision = response.headers.get("ETag");
      }
    } catch {
      statusEl.textContent = "Couldn't read the current deny.json; showing the one the page was made with. Reload before exporting.";
    }
  }
  setState(base);
  const draft = localStorage.getItem(DRAFT);
  if (draft !== null) {
    try {
      // Applied to the current list, so rejects saved meanwhile (another tab) are kept.
      setState(restoreDraft(draft, base));
      if (unsaved()) statusEl.textContent = "Restored unsaved changes from this browser.";
    } catch {
      localStorage.removeItem(DRAFT);
    }
  }
  render();
}
start();
`;
