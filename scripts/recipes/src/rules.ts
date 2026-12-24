// Recipes by rule (docs/specs/11-scene-recipes.md §8b), for the words that nobody writes one for: the
// word's category gives the background, the ground and the props, the colour table its colours. A word
// with neither gets no recipe, and stays the outline that it is today.
import { readFileSync } from "node:fs";
import {
  isColourName,
  normalizeWord,
  parseRecipe,
  type ColourName,
  type Ground,
  type Recipe,
  type RecipeFill,
  type RecipePart,
} from "@autosketch/shared";
import { areasOf } from "./describe";
import type { Library } from "./library";

const DATA = new URL("../data/", import.meta.url);

/** What a drawing's closed areas must cover of its box for its colours to be worth it, in percent. */
const MIN_CLOSED = 10;
/**
 * And of what the word's best drawing closes. Not simply the best first: that would be the fattest
 * doodle, not a typical one.
 */
const SHARE_OF_BEST = 0.5;
/** How many drawings a recipe names. */
const MOST_DRAWINGS = 8;
/** The list of words that stay outlines on purpose: signs, shapes, words without a picture's colour. */
export const NO_CATEGORY = "none";

export type Template = {
  name: string;
  /** What belongs in it, in words. */
  about: string;
  /**
   * The first of these that isn't one of the subject's own colours is the background; if both are, the
   * first.
   */
  backgrounds: ColourName[];
  ground?: Ground;
  horizon?: Ground;
  floats?: boolean;
  /** For words without colours of their own: skin for the body, yellow for a face. */
  colours?: ColourName[];
  props?: RecipePart[];
  details?: RecipePart[];
  /** Words to show it with. */
  examples: string[];
};

export type Tables = {
  templates: Template[];
  /** Category → its words. `none` holds the words that stay outlines. */
  words: Record<string, string[]>;
  /** Word → its main colour, and the colour of its smaller areas if that is another one. */
  colours: Record<string, ColourName[]>;
};

const read = <T>(name: string) => JSON.parse(readFileSync(new URL(name, DATA), "utf8")) as T;

/** The three tables as committed. Anything wrong in them stops the run, with all that is wrong. */
export function readTables(library: Library): Tables {
  const tables: Tables = {
    templates: read("templates.json"),
    words: read("words.json"),
    colours: read("colours.json"),
  };
  const problems = tableProblems(tables, library);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return tables;
}

export function tableProblems({ templates, words, colours }: Tables, library: Library): string[] {
  const problems: string[] = [];
  const names = templates.map(({ name }) => name);
  for (const name of [...names, NO_CATEGORY])
    if (!(name in words)) problems.push(`${name}: no words`);

  const categories = new Map<string, string>();
  for (const [name, list] of Object.entries(words)) {
    if (name !== NO_CATEGORY && !names.includes(name)) problems.push(`${name}: no template`);
    for (const word of list) {
      const other = categories.get(word);
      if (other !== undefined) problems.push(`"${word}" is in ${other} and ${name}`);
      if (normalizeWord(word) !== word) problems.push(`${name}: "${word}" is not normalized`);
      if (!library.isLibraryWord(word)) problems.push(`${name}: "${word}" is not a library word`);
      categories.set(word, name);
    }
  }
  const checkColours = (where: string, list: readonly unknown[]) => {
    if (list.length < 1 || list.length > 2) problems.push(`${where}: give one or two colours`);
    for (const colour of list)
      if (!isColourName(colour)) problems.push(`${where}: no colour "${colour}"`);
  };
  for (const template of templates) {
    const { name, backgrounds, colours: usual, examples } = template;
    if (new Set(backgrounds).size < 2)
      problems.push(`${name}: needs two backgrounds to choose from`);
    if (usual !== undefined) checkColours(name, usual);
    if (examples.length === 0) problems.push(`${name}: no example`);
    for (const word of examples) {
      if (categories.get(word) !== name)
        problems.push(`${name}: its example "${word}" isn't in it`);
    }
    // The scene itself, checked like a recipe, with each of its backgrounds.
    const { ground, horizon, floats, props, details } = template;
    const found = backgrounds.flatMap((colour) => {
      const background = { colour, ground, horizon };
      const scene = { word: "scene", subject: examples[0], background, floats, props, details };
      return parseRecipe(scene, library.isLibraryWord).problems;
    });
    for (const problem of new Set(found)) problems.push(`${name}: ${problem}`);
  }
  for (const [word, list] of Object.entries(colours)) {
    if (!library.isLibraryWord(word)) problems.push(`colours: "${word}" is not a library word`);
    checkColours(`colours, "${word}"`, list);
  }
  return problems;
}

export function templateOf(word: string, { templates, words }: Tables): Template | null {
  return templates.find(({ name }) => words[name]?.includes(word)) ?? null;
}

/** The word's recipe by rule. Null if the tables say nothing about it, or it has no drawing. */
export function ruleRecipe(word: string, tables: Tables, library: Library): Recipe | null {
  const template = templateOf(word, tables);
  const known = Object.hasOwn(tables.colours, word) ? tables.colours[word] : undefined;
  if (!library.isLibraryWord(word) || (template === null && known === undefined)) return null;

  const { ground, horizon, floats = false } = template ?? {};
  // Without a colour the subject is white like paper, or the background would show through it.
  const [main = "White", second = main] = known ?? template?.colours ?? [];
  const drawings = fillable(word, { ground: ground ?? "none", floats }, library);
  const fills: RecipeFill[] =
    second === main
      ? [{ region: "rest", colour: main }]
      : [
          { region: "largest", colour: main },
          { region: "rest", colour: second },
        ];
  const recipe: Recipe = { word, subject: word };
  if (drawings.length > 0) Object.assign(recipe, { drawings, fills });
  if (template === null) return recipe;

  const [usual = "White", ...others] = template.backgrounds;
  const taken = [main, second];
  const colour = taken.includes(usual)
    ? (others.find((one) => !taken.includes(one)) ?? usual)
    : usual;
  recipe.background = { colour };
  if (ground !== undefined) recipe.background.ground = ground;
  if (horizon !== undefined) recipe.background.horizon = horizon;
  if (floats) recipe.floats = true;

  // No tree beside a tree.
  const picture = pictureOf(word, library);
  const others_ = (list: readonly RecipePart[] = []) =>
    list.filter((part) => part.word === undefined || pictureOf(part.word, library) !== picture);
  const props = others_(template.props);
  const details = others_(template.details);
  if (props.length > 0) recipe.props = props;
  if (details.length > 0) recipe.details = details;
  return recipe;
}

const pictureOf = (word: string, library: Library) => library.drawingsOf(word)[0]?.id;

/** The word's drawings that have enough to fill, in the library's order. */
function fillable(
  word: string,
  setting: { ground: Ground; floats: boolean },
  library: Library,
): string[] {
  const drawings = library.drawingsOf(word).map((drawing) => ({
    id: drawing.id,
    closed: areasOf(drawing, setting).reduce((sum, { percent }) => sum + percent, 0),
  }));
  const best = Math.max(...drawings.map(({ closed }) => closed));
  return drawings
    .filter(({ closed }) => closed >= Math.max(MIN_CLOSED, best * SHARE_OF_BEST))
    .slice(0, MOST_DRAWINGS)
    .map(({ id }) => id);
}
