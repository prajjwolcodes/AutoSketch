// The categories for the user to look at (docs/specs/11-scene-recipes.md §8b): each with its template
// in words, all of its words, and two of them drawn by rule. The same as text goes into the report, with
// the words whose drawings belong in different categories, and those that borrow a picture from another.
import type { Recipe, RecipePart } from "@autosketch/shared";
import type { Library } from "./library";
import { borrowed, splitWords, type Split } from "./meanings";
import { escape, figure, seconds, slug, STYLE } from "./page";
import type { Rendered } from "./render";
import { makeRules, type Source } from "./rules";
import { NO_CATEGORY, type Colours, type Tables, type Template } from "./tables";

const PLACES = {
  "sky-left": "in the sky, left",
  "sky-right": "in the sky, right",
  top: "on top",
  "ground-left": "left",
  "ground-right": "right",
  "on-subject": "on it",
  around: "around it",
  main: "in the middle",
} as const;

const named = (part: RecipePart) => {
  const what = part.word ?? part.primitive.replaceAll("-", " ");
  return part.count === undefined ? what : `${part.count} × ${what}`;
};

/** What surrounds the subject, each with its place. */
export const surroundings = ({ props = [], details = [] }: Template): string =>
  [...props, ...details].map((part) => `${named(part)} (${PLACES[part.slot]})`).join(", ") ||
  "nothing";

const groundOf = ({ ground = "none", horizon, floats }: Template) =>
  [ground, horizon && `${horizon} behind`, floats && ground !== "none" && "the subject above it"]
    .filter(Boolean)
    .join(", ");

/** The words by the category of the drawing that each starts with; `none` has an entry of its own. */
export function wordsShown(tables: Tables, library: Library): Map<string, string[]> {
  const rules = makeRules(tables, library);
  const shown = new Map<string, string[]>(
    [...tables.templates.map(({ name }) => name), NO_CATEGORY].map((name) => [name, []]),
  );
  for (const word of Object.values(tables.words).flat().sort()) {
    const [first] = library.drawingsOf(word);
    if (first !== undefined) shown.get(rules.categoryOf(word, first.id))?.push(word);
  }
  return shown;
}

const counts = (shown: ReadonlyMap<string, readonly string[]>) => {
  const none = shown.get(NO_CATEGORY)?.length ?? 0;
  const total = [...shown.values()].reduce((sum, words) => sum + words.length, 0);
  return { all: total - none, none };
};

export type Example = { recipe: Recipe; rendered: Rendered; source: Source };

/** Where an example's colours are from. */
const SOURCES: Record<Source, string> = {
  drawing: "own colours",
  word: "the word's colours",
  category: "the category's colour",
  white: "no colour known",
};

export function categoriesPage(
  tables: Tables,
  library: Library,
  examples: ReadonlyMap<string, readonly Example[]>,
  generatedAt: Date,
): string {
  const shown = wordsShown(tables, library);
  const { all, none } = counts(shown);
  const { templates } = tables;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>AutoSketch: categories and their templates</title>
${STYLE}
<h1>${templates.length} categories and their templates</h1>
<p>${all} drawable words start with a drawing that is in a category, and ${none} with one that is in none. A
category says what is behind and around a drawing; the colour tables say which colours are in it. A drawing
with a colour of its own is drawn in it. One without stays white, but still gets the surroundings. One with
neither stays the outline that it is today.</p>
<p>All colours are on their own page, to click on what is wrong: <code>pnpm --filter recipes colours</code>
writes <code>scripts/recipes/out/colours.html</code>.</p>
<nav>${[...templates.map(({ name }) => name), NO_CATEGORY].map((name) => `<a href="#${slug(name)}">${escape(name)}</a>`).join("")}</nav>
${templates.map((template) => section(template, shown.get(template.name) ?? [], examples.get(template.name) ?? [])).join("\n")}
<section id="${NO_CATEGORY}">
<h2>None: ${none} words</h2>
<p>Signs, shapes and words that no surroundings fit. They stay outlines, unless one gets a colour.</p>
<p>${escape((shown.get(NO_CATEGORY) ?? []).join(", "))}</p>
</section>
<p><small>Made ${generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC by
<code>pnpm --filter recipes categories</code>. Drawings: Quick, Draw! by Google (CC BY 4.0) and the icon
sets in the README.</small></p>
</html>
`;
}

function section(template: Template, words: readonly string[], examples: readonly Example[]) {
  const { name, about, backgrounds, colours } = template;
  const [first = "White", ...others] = backgrounds;
  const figures = examples.map(({ recipe, rendered, source }) => {
    const { scene, ms } = rendered.rich;
    const skipped = scene.skipped.map((s) => `; ${s.what} not filled: ${s.why}`).join("");
    const caption = `<b>${escape(recipe.word)}</b>: ${SOURCES[source]} <small>(${seconds(ms.fast)}${escape(skipped)})</small>`;
    return figure(scene.canvas, caption, `${recipe.word}, by rule`);
  });
  return `<section id="${slug(name)}">
<h2>${escape(name)}: ${words.length} words</h2>
<p>${escape(about[0]?.toUpperCase() + about.slice(1))}.</p>
<p><b>Background:</b> ${first} (${others.join(", ")} if the subject is ${first}). <b>Ground:</b>
${groundOf(template)}. <b>Around it:</b> ${escape(surroundings(template))}.${colours === undefined ? "" : ` <b>Usual colour:</b> ${colours.join(", ")}.`}</p>
<div class="pair">${figures.join("\n")}</div>
<details class="skip"><summary>All ${words.length} words</summary>${escape(words.join(", "))}</details>
</section>`;
}

/** The list for docs/reports/: only what the tables and the library say, so it changes when they do. */
export function categoriesReport(tables: Tables, library: Library): string {
  const shown = wordsShown(tables, library);
  const { all, none } = counts(shown);
  const rules = makeRules(tables, library);
  const { two, partly } = splitWords(tables, library, rules);
  const others = borrowed(tables, library, rules);
  const elsewhere = others.filter(({ own, picture }) => own.category !== picture.category);
  const colourOnly = others.filter(({ own, picture }) => own.category === picture.category);
  const rows = tables.templates.map((template) => {
    const { name, about, backgrounds, examples } = template;
    const words = shown.get(name) ?? [];
    return `| **${name}** | ${words.length} | ${about}; ${examples.join(", ")} | ${backgrounds.join(" / ")} | ${groundOf(template)} | ${surroundings(template)} |`;
  });
  return `# Scene categories and their templates (M11)

*Written by \`pnpm --filter recipes categories\` from the tables in \`scripts/recipes/data/\`; don't edit it by
hand. The rules are in spec 11 §8b. The same with pictures and all words: \`scripts/recipes/out/categories.html\`,
by the same command.*

- **${all} drawable words** in ${tables.templates.length} categories, and ${none} in none, counted by the drawing that each
  word starts with. The category belongs to the drawing; only a word that borrows its picture has its own.
- **Background:** the first colour, or the second if the first is one of the subject's own.
- **Usual colours,** for drawings without one of their own: ${usual(tables)}.

| Category | Words | What belongs in it | Background | Ground | Around the subject |
|---|---|---|---|---|---|
${rows.join("\n")}

**None (${none}), outline only:** ${(shown.get(NO_CATEGORY) ?? []).join(", ")}.

## Words where two drawings belong in different categories
${count(two)} words, ${two.length} rows. Each drawing gets the scene and the colours of what it shows, also when "Draw another"
switches to it. A word that borrows its picture isn't here: all of its drawings get the word's scene.

| Word | Its drawings |
|---|---|
${two.map(splitRow).join("\n")}

Only some of the drawings are in a category, and the others in none, so these stay outlines:

| Word | Its drawings |
|---|---|
${partly.map(splitRow).join("\n")}

## Words drawn with a picture from another category
${elsewhere.length} words. The scene is the word's own, and the colours are the picture's.

| Word | Its scene | Its picture is in |
|---|---|---|
${elsewhere.map(({ word, own, picture }) => `| ${word} | ${own.category} | ${picture.category} |`).join("\n")}

The same category, but the picture's colours, because another word has the same drawing: ${colourOnly.map(({ word, own, picture }) => `${word} (${colourText(picture.colours)}, not ${colourText(own.colours)})`).join(", ")}.
`;
}

const count = (split: readonly Split[]) => split.reduce((sum, { words }) => sum + words.length, 0);

const splitRow = ({ words, places }: Split) =>
  `| **${words.join(", ")}** | ${places
    .map(({ category, drawings, doodles }) => {
      const icons = drawings.map((id) => `\`${id}\``).join(", ");
      const few = drawings.length <= 4 ? ` (${icons})` : "";
      const what = `${drawings.length} doodle${drawings.length === 1 ? "" : "s"}${few}`;
      return `${doodles ? what : icons}: ${category}`;
    })
    .join("; ")} |`;

export const colourText = (colours: Colours): string =>
  typeof colours === "string" ? "no colour" : colours.join(" and ").toLowerCase();

const usual = ({ templates }: Tables) =>
  templates
    .flatMap(({ name, colours }) =>
      colours ? `${name} ${colours.join(" and ").toLowerCase()}` : [],
    )
    .join(", ");
