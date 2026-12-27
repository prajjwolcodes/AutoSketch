// What the colour review shows (docs/specs/11-scene-recipes.md §9a): one card for all words that have the
// same drawings, and on it a row for each recipe by rule, with every drawing that the recipe names, drawn
// from it. The tables' proposals: what the user rejected is shown too, marked, so that it can be undone.
import {
  autoBrush,
  composeScene,
  PART_BRUSH,
  recipeFor,
  type GameCanvas,
  type Look,
  type Recipe,
} from "@autosketch/shared";
import type { Library } from "./library";
import { borrowed, isTwoThings } from "./meanings";
import { CANVAS } from "./render";
import { rejectEntry, type Rejects } from "./rejects";
import { makeRules, type DrawingLook, type Rules, type Source } from "./rules";
import { drawingKeys, NO_CATEGORY, type Tables } from "./tables";

/** The words of a card. */
export type Group = {
  words: string[];
  /** Of the first of their drawings that is in one. */
  category: string;
  /** Those of the words that borrow a picture from another category, with which: "starfish (space)". */
  elsewhere: string[];
};

export type Row = {
  /** The keys of the entries that these colours are from: what a click on them rejects. */
  keys: string[];
  /** `none`: nothing around it. */
  category: string;
  colours: string[];
  source: Source;
  /** Whether there is anything to colour in these drawings. */
  fillable: boolean;
  /** What is drawn instead, with these colours rejected, with this scene, and with both. */
  instead: { colours: string; scene: string; both: string };
  pictures: Picture[];
};
export type Picture = {
  /** The drawing's own key: what a click on it rejects. */
  key: string;
  png: string;
  /** Fills that were left out, in words. */
  skipped: string;
};
export type Card = Group & {
  rows: Row[];
  /** Whether two of the drawings belong in different categories. */
  twoMeanings: boolean;
  /** How many drawings the words have, and the keys of those that stay outlines, icons only. */
  drawings: number;
  outlines: string[];
};

/** The tables without what the user rejected. */
export const proposals = (tables: Tables): Tables => ({
  ...tables,
  rejects: { version: 1, colours: [], scenes: [] },
});

/**
 * The words by their drawings, in the categories' order. A word that differs from the others in what the
 * tables say of the same drawings (they have no entry of their own) gets a card for itself.
 */
export function groupsOf(tables: Tables, library: Library, rules: Rules): Group[] {
  const groups = new Map<string, Group>();
  const elsewhere = new Map(
    borrowed(tables, library, rules).flatMap(({ word, own, picture }) =>
      own.category === picture.category ? [] : [[word, `${word} (${picture.category})`] as const],
    ),
  );
  for (const word of Object.values(tables.words).flat()) {
    const drawings = library.drawingsOf(word);
    if (drawings.length === 0) continue;
    const key = drawings
      .map(({ id }) => {
        const look = rules.lookOf(word, id);
        return `${id} ${rules.categoryOf(word, id)} ${look?.colours.join()}`;
      })
      .join();
    let group = groups.get(key);
    if (group === undefined) {
      const categories = drawings.map(({ id }) => rules.categoryOf(word, id));
      const category = categories.find((name) => name !== NO_CATEGORY) ?? NO_CATEGORY;
      group = { words: [], category, elsewhere: [] };
      groups.set(key, group);
    }
    group.words.push(word);
    const own = elsewhere.get(word);
    if (own !== undefined) group.elsewhere.push(own);
  }
  const order = [...tables.templates.map(({ name }) => name), NO_CATEGORY];
  return [...groups.values()].sort(
    (a, b) =>
      order.indexOf(a.category) - order.indexOf(b.category) ||
      a.words[0]!.localeCompare(b.words[0]!, "en"),
  );
}

/** Draws a group's card. `picture` turns a canvas into what the page shows. */
export function drawCard(
  group: Group,
  rules: Rules,
  library: Library,
  parts: Readonly<Record<string, Look>>,
  picture: (canvas: GameCanvas) => string,
): Card {
  const word = group.words[0]!;
  const quickdraw = library.quickdrawOf(word);
  const drawings = library.drawingsOf(word);
  const made = rules.recipesOf(word);
  const rows = made.map(({ recipe, keys, template, colours, source }) => ({
    keys,
    category: template?.name ?? NO_CATEGORY,
    colours: [...colours],
    source,
    fillable: recipe.fills !== undefined,
    instead: insteadOf(word, recipe.drawings[0] ?? "", rules, {
      version: 1,
      colours: keys.map((key) => rejectEntry(key, colours)),
      scenes: keys.map((key) => rejectEntry(key, template?.name ?? NO_CATEGORY)),
    }),
    pictures: recipe.drawings.map((id) => {
      const { canvas, skipped, missing } = compose(id, recipe, library, parts);
      return {
        key: drawingKeys(id, quickdraw)[0],
        png: picture(canvas),
        skipped: [
          ...skipped.map((s) => `${s.what}, ${s.region} (${s.colour}): not filled, ${s.why}`),
          ...missing,
        ].join("; "),
      };
    }),
  }));
  const drawn = new Set(made.flatMap(({ recipe }) => recipe.drawings));
  const outlines =
    quickdraw === null ? drawings.flatMap(({ id }) => (drawn.has(id) ? [] : id)) : [];
  const twoMeanings = isTwoThings(drawings.map(({ id }) => rules.categoryOf(word, id)));
  return { ...group, rows, drawings: drawings.length, outlines, twoMeanings };
}

/** What a drawing would get with its row's colours or scene rejected, in words. */
function insteadOf(word: string, id: string, rules: Rules, rejects: Rejects): Row["instead"] {
  const text = (look: DrawingLook | null) => {
    if (look === null) return "today's outline";
    const colours = look.colours.join(" and ").toLowerCase();
    return look.template === null ? `${colours}, nothing around it` : colours;
  };
  return {
    colours: text(rules.lookOf(word, id, { ...rejects, scenes: [] })),
    scene: text(rules.lookOf(word, id, { ...rejects, colours: [] })),
    both: text(rules.lookOf(word, id, rejects)),
  };
}

function compose(
  id: string,
  recipe: Recipe,
  library: Library,
  parts: Readonly<Record<string, Look>>,
) {
  const own = recipeFor(id, [recipe]);
  if (own === null) throw new Error(`"${recipe.word}" has no recipe for ${id}`);
  const { width, height } = CANVAS;
  const scene = composeScene(own, {
    width,
    height,
    brush: autoBrush(width),
    partBrush: PART_BRUSH,
    library: library.drawingsOf,
    parts,
  });
  if (scene.drawing !== id) throw new Error(`"${recipe.word}" was drawn with ${scene.drawing}`);
  return scene;
}

/** What a worker needs to draw cards: the same as `makeRules(proposals(tables), library)` elsewhere. */
export const proposedRules = (tables: Tables, library: Library) =>
  makeRules(proposals(tables), library);
