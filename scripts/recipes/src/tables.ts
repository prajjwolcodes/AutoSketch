// The tables behind the recipes by rule (docs/specs/11-scene-recipes.md §8b): the categories with their
// templates; which category and which colours each drawing belongs to; the same for each word, for a
// drawing that has no entry of its own; and what the user rejected in the colour review.
import { readFileSync } from "node:fs";
import {
  isColourName,
  normalizeWord,
  parseRecipe,
  type ColourName,
  type Ground,
  type RecipePart,
} from "@autosketch/shared";
import type { Library } from "./library";
import { readRejects, type Rejects } from "./rejects";

const DATA = new URL("../data/", import.meta.url);

/** What stays an outline on purpose: signs, shapes, words without a picture's colour. */
export const NO_CATEGORY = "none";
/** In a colour table: looked at, and there is no obvious colour. */
export const NO_COLOUR = "none";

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
  /** For drawings without colours of their own: skin for the body, yellow for a face. */
  colours?: ColourName[];
  props?: RecipePart[];
  details?: RecipePart[];
  /** Words to show it with. */
  examples: string[];
};

/** The main colour, and the colour of the smaller areas if that is another one. */
export type Colours = ColourName[] | typeof NO_COLOUR;

export type Tables = {
  templates: Template[];
  /**
   * Category → its drawings, each with its colours. The key is an icon (`tabler:cat`), all doodles of a
   * Quick, Draw! category (`quickdraw:cat`), or one of them that shows something else
   * (`quickdraw:bat/6000013987545088`, for cricket). `none` holds the drawings without a scene.
   */
  drawings: Record<string, Record<string, Colours>>;
  /** Category → its words. Only for a drawing that isn't in `drawings`, like the next table. */
  words: Record<string, string[]>;
  /** Word → its colours. */
  colours: Record<string, Colours>;
  rejects: Rejects;
};

/**
 * A drawing's keys in the tables, the narrowest first. `quickdraw` is the category whose doodles draw the
 * word, or null for an icon, whose id says which set it is from.
 */
export function drawingKeys(id: string, quickdraw: string | null): [string, ...string[]] {
  return quickdraw === null ? [id] : [`quickdraw:${quickdraw}/${id}`, `quickdraw:${quickdraw}`];
}

const read = <T>(name: string) => JSON.parse(readFileSync(new URL(name, DATA), "utf8")) as T;

/** The tables as committed. Anything wrong in them stops the run, with all that is wrong. */
export function readTables(library: Library): Tables {
  const tables: Tables = {
    templates: read("templates.json"),
    drawings: read("drawings.json"),
    words: read("words.json"),
    colours: read("colours.json"),
    rejects: readRejects(),
  };
  const problems = tableProblems(tables, library);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return tables;
}

export function tableProblems(tables: Tables, library: Library): string[] {
  const { templates, words, colours, drawings } = tables;
  const problems: string[] = [];
  const names = templates.map(({ name }) => name);
  for (const name of [...names, NO_CATEGORY]) {
    if (!(name in words)) problems.push(`${name}: no words`);
    if (!(name in drawings)) problems.push(`${name}: no drawings`);
  }
  for (const name of new Set([...Object.keys(words), ...Object.keys(drawings)])) {
    if (name !== NO_CATEGORY && !names.includes(name)) problems.push(`${name}: no template`);
  }

  const checkColours = (where: string, list: unknown) => {
    if (list === NO_COLOUR) return;
    if (!Array.isArray(list) || list.length < 1 || list.length > 2) {
      problems.push(`${where}: give one or two colours, or "${NO_COLOUR}"`);
    } else {
      for (const colour of list)
        if (!isColourName(colour)) problems.push(`${where}: no colour "${colour}"`);
    }
  };

  // The words, each once, and a colour or "none" for all that are in a category.
  const categories = new Map<string, string>();
  for (const [name, list] of Object.entries(words)) {
    for (const word of list) {
      const other = categories.get(word);
      if (other !== undefined) problems.push(`"${word}" is in ${other} and ${name}`);
      if (normalizeWord(word) !== word) problems.push(`${name}: "${word}" is not normalized`);
      if (!library.isLibraryWord(word)) problems.push(`${name}: "${word}" is not a library word`);
      if (name !== NO_CATEGORY && !Object.hasOwn(colours, word))
        problems.push(`colours: nothing for "${word}"`);
      categories.set(word, name);
    }
  }
  for (const [word, list] of Object.entries(colours)) {
    if (!categories.has(word)) problems.push(`colours: "${word}" is not in words.json`);
    checkColours(`colours, "${word}"`, list);
  }

  // The drawings, each once, and only those that a word can show.
  const known = new Set<string>();
  for (const word of categories.keys()) {
    const quickdraw = library.quickdrawOf(word);
    for (const { id } of library.drawingsOf(word))
      for (const key of drawingKeys(id, quickdraw)) known.add(key);
  }
  const places = new Map<string, string>();
  for (const [name, list] of Object.entries(drawings)) {
    for (const [key, value] of Object.entries(list)) {
      const other = places.get(key);
      if (other !== undefined) problems.push(`${key} is in ${other} and ${name}`);
      if (!known.has(key)) problems.push(`${name}: no word shows ${key}`);
      checkColours(`${name}, ${key}`, value);
      places.set(key, name);
    }
  }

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
      const subject = { subject: examples[0], drawings: ["any"] };
      const scene = { word: "scene", ...subject, background, floats, props, details };
      return parseRecipe(scene, library.isLibraryWord).problems;
    });
    for (const problem of new Set(found)) problems.push(`${name}: ${problem}`);
  }
  return problems;
}
