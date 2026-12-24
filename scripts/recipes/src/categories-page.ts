// The categories for the user to look at (docs/specs/11-scene-recipes.md §8b): each with its template
// in words, all of its words, and two of them drawn by rule. The same as text goes into the report.
import type { Recipe, RecipePart } from "@autosketch/shared";
import { escape, figure, seconds, slug, STYLE } from "./page";
import type { Rendered } from "./render";
import { NO_CATEGORY, type Tables, type Template } from "./rules";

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

const counts = ({ templates, words }: Tables) => {
  const all = templates.map(({ name }) => words[name]?.length ?? 0).reduce((a, b) => a + b, 0);
  return { all, none: words[NO_CATEGORY]?.length ?? 0 };
};

export type Example = { recipe: Recipe; rendered: Rendered; coloured: "table" | "category" | "no" };

export function categoriesPage(
  tables: Tables,
  examples: ReadonlyMap<string, readonly Example[]>,
  generatedAt: Date,
): string {
  const { all, none } = counts(tables);
  const { templates, words } = tables;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>AutoSketch: categories and their templates</title>
${STYLE}
<h1>${templates.length} categories and their templates</h1>
<p>${all} drawable words are in a category, and ${none} are in none. A category says what is behind and
around a drawing; the colour table says which colours are in it. A word with a colour of its own is drawn
in it. A word without one stays white, but still gets the surroundings. A word with neither stays the
outline that it is today.</p>
<p>The colour table only has the words of this page so far.</p>
<nav>${[...templates.map(({ name }) => name), NO_CATEGORY].map((name) => `<a href="#${slug(name)}">${escape(name)}</a>`).join("")}</nav>
${templates.map((template) => section(template, words[template.name] ?? [], examples.get(template.name) ?? [])).join("\n")}
<section id="${NO_CATEGORY}">
<h2>None: ${none} words</h2>
<p>Signs, shapes and words that no surroundings fit. They stay outlines, unless one gets a colour.</p>
<p>${escape((words[NO_CATEGORY] ?? []).join(", "))}</p>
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
  const figures = examples.map(({ recipe, rendered, coloured }) => {
    const { scene, ms } = rendered.rich;
    const how = { table: "own colours", category: "the category's colour", no: "no colour known" };
    const skipped = scene.skipped.map((s) => `; ${s.what} not filled: ${s.why}`).join("");
    const caption = `<b>${escape(recipe.word)}</b>: ${how[coloured]} <small>(${seconds(ms.fast)}${escape(skipped)})</small>`;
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

/** The list for docs/reports/: only what the tables say, so it changes when they do. */
export function categoriesReport(tables: Tables): string {
  const { all, none } = counts(tables);
  const rows = tables.templates.map((template) => {
    const { name, about, backgrounds, examples } = template;
    const words = tables.words[name] ?? [];
    return `| **${name}** | ${words.length} | ${about}; ${examples.join(", ")} | ${backgrounds.join(" / ")} | ${groundOf(template)} | ${surroundings(template)} |`;
  });
  return `# Scene categories and their templates (M11)

*Written by \`pnpm --filter recipes categories\` from \`scripts/recipes/data/templates.json\` and
\`words.json\`; don't edit it by hand. The rules are in spec 11 §8b. The same with pictures and all words:
\`scripts/recipes/out/categories.html\`, by the same command.*

- **${all} drawable words** in ${templates(tables)} categories, and ${none} in none.
- **Background:** the first colour, or the second if the first is one of the subject's own.
- **Usual colours,** for words without one of their own: ${usual(tables)}.

| Category | Words | What belongs in it | Background | Ground | Around the subject |
|---|---|---|---|---|---|
${rows.join("\n")}

**None (${none}), outline only:** ${(tables.words[NO_CATEGORY] ?? []).join(", ")}.
`;
}

const templates = ({ templates }: Tables) => templates.length;
const usual = ({ templates }: Tables) =>
  templates
    .flatMap(({ name, colours }) =>
      colours ? `${name} ${colours.join(" and ").toLowerCase()}` : [],
    )
    .join(", ");
