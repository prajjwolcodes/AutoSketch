// Recipes by rule (docs/specs/11-scene-recipes.md §8b), for what nobody writes a recipe for. The scene
// and the colours belong to a drawing, not to a word: "bat" has doodles of the animal and one of a bat
// for cricket. So a word gets one recipe for each kind of picture that it has, and each names the
// drawings that it is for. Only a word that borrows its picture says itself what is around it: a starfish
// is drawn as a star, and belongs in the sea. A drawing without a category and without a colour gets no
// recipe, and stays the outline that it is today.
import type {
  ColourName,
  LibraryDrawing,
  Recipe,
  RecipeFill,
  RecipePart,
} from "@autosketch/shared";
import { areasOf } from "./describe";
import type { Library } from "./library";
import { rejectEntry, type Rejects } from "./rejects";
import {
  drawingKeys,
  NO_CATEGORY,
  NO_COLOUR,
  type Colours,
  type Tables,
  type Template,
} from "./tables";

/** What a doodle's closed areas must cover of its box for its colours to be worth it, in percent. */
const MIN_CLOSED = 10;
/**
 * And of what the best of its kind closes. Not simply the best first: that would be the fattest doodle,
 * not a typical one.
 */
const SHARE_OF_BEST = 0.5;
/** How many of a word's doodles get a recipe. Those with an entry of their own always do. */
const MOST_DOODLES = 8;

/** Where a drawing's colours are from: its own entry, its word's, the category's usual ones, or none. */
export type Source = "drawing" | "word" | "category" | "white";

/** What the tables give a drawing. */
export type DrawingLook = {
  /** The key of its entry. For a drawing without one: the one that an entry would get. */
  key: string;
  /** What surrounds it; null for nothing. */
  template: Template | null;
  /** Its main colour, and the smaller areas' if that is another one. */
  colours: readonly ColourName[];
  source: Source;
};

export type RuleRecipe = {
  recipe: Recipe & { drawings: string[] };
  /** The keys of its drawings' entries: one, unless several entries say the same. */
  keys: string[];
  template: Template | null;
  colours: readonly ColourName[];
  source: Source;
};

export type Rules = {
  /** What one of a word's drawings gets, with `more` rejected too. Null: it stays an outline. */
  lookOf: (word: string, id: string, more?: Rejects) => DrawingLook | null;
  /** What the tables say of one of a word's drawings, whatever was rejected. */
  entryOf: (word: string, id: string) => Entry | null;
  /** The same of the picture itself, also if the word borrows it and puts it somewhere else. */
  pictureOf: (word: string, id: string) => Entry | null;
  /** The category that the word's drawing is put in, whatever was rejected; `none` for none. */
  categoryOf: (word: string, id: string) => string;
  /** The word's recipes, that of its first drawing first. None for a word that stays an outline. */
  recipesOf: (word: string) => RuleRecipe[];
};

/** A drawing's own entry in the tables, or its word's if it has none. */
export type Entry = {
  key: string;
  category: string;
  colours: Colours;
  source: "drawing" | "word";
};

export function makeRules(tables: Tables, library: Library): Rules {
  const templates = new Map(tables.templates.map((template) => [template.name, template]));
  const entries = new Map(
    Object.entries(tables.drawings).flatMap(([category, list]) =>
      Object.entries(list).map(([key, colours]) => [key, { category, colours }] as const),
    ),
  );
  const categories = new Map(
    Object.entries(tables.words).flatMap(([category, list]) =>
      list.map((word) => [word, category] as const),
    ),
  );
  const colours = new Map(Object.entries(tables.colours));
  const rejects = {
    colours: new Set(tables.rejects.colours),
    scenes: new Set(tables.rejects.scenes),
  };

  const pictureOf = (word: string, id: string): Entry | null => {
    const keys = drawingKeys(id, library.quickdrawOf(word));
    for (const key of keys) {
      const entry = entries.get(key);
      if (entry !== undefined) return { key, ...entry, source: "drawing" };
    }
    const [category, own] = [categories.get(word), colours.get(word)];
    if (category === undefined && own === undefined) return null;
    const key = keys.at(-1) ?? id;
    return {
      key,
      category: category ?? NO_CATEGORY,
      colours: own ?? NO_COLOUR,
      source: "word",
    };
  };

  /** A borrowed picture keeps its colours, and is put where the word belongs. */
  const entryOf = (word: string, id: string): Entry | null => {
    const picture = pictureOf(word, id);
    const category = library.borrows(word) ? categories.get(word) : undefined;
    return picture === null || category === undefined ? picture : { ...picture, category };
  };

  const lookOf = (word: string, id: string, more?: Rejects): DrawingLook | null => {
    const entry = entryOf(word, id);
    if (entry === null) return null;
    const keys = drawingKeys(id, library.quickdrawOf(word));
    const rejected = (list: keyof typeof rejects, what: string | readonly string[]) =>
      keys.some((key) => {
        const reject = rejectEntry(key, what);
        return rejects[list].has(reject) || more?.[list].includes(reject);
      });

    const { key, category, source } = entry;
    const template = rejected("scenes", category) ? null : (templates.get(category) ?? null);
    const choices: { colours: readonly ColourName[]; source: Source }[] = [];
    if (entry.colours !== NO_COLOUR) choices.push({ colours: entry.colours, source });
    if (template !== null) {
      if (template.colours !== undefined) {
        choices.push({ colours: template.colours, source: "category" });
      }
      // White like paper, or the background would show through it.
      choices.push({ colours: ["White"], source: "white" });
    }
    const choice = choices.find((one) => !rejected("colours", one.colours));
    return choice === undefined ? null : { key, template, ...choice };
  };

  /**
   * The drawings that get a recipe: every icon; of a word's doodles the first 8 with something to colour,
   * or simply the first 8 if none has; and every other doodle with an entry of its own. Neither an entry
   * nor a reject changes which are the first 8, so that correcting one of them never brings in another
   * that nobody has looked at.
   */
  const chosen = (word: string): LibraryDrawing[] => {
    const drawings = [...library.drawingsOf(word)];
    const quickdraw = library.quickdrawOf(word);
    if (quickdraw === null) return drawings;
    const closed = drawings.map((drawing) =>
      closedShare(drawing, templates.get(entryOf(word, drawing.id)?.category ?? "") ?? null),
    );
    const enough = Math.max(MIN_CLOSED, Math.max(...closed) * SHARE_OF_BEST);
    const fillable = drawings.filter((_, i) => (closed[i] ?? 0) >= enough);
    const first = (fillable.length > 0 ? fillable : drawings).slice(0, MOST_DOODLES);
    return drawings.filter(
      (drawing) => first.includes(drawing) || entries.has(drawingKeys(drawing.id, quickdraw)[0]),
    );
  };

  const recipesOf = (word: string): RuleRecipe[] => {
    const looks = chosen(word).flatMap((drawing) => {
      const look = lookOf(word, drawing.id);
      return look === null
        ? []
        : { id: drawing.id, look, fillable: closedShare(drawing, look.template) > 0 };
    });
    const alike = groupBy(looks, ({ look: { template, colours }, fillable }) =>
      [template?.name, colours.join(), fillable].join(": "),
    );
    return alike.flatMap((group) => {
      const [first] = group;
      if (first === undefined) return [];
      const { template, colours, source } = first.look;
      // On white and with nothing to colour it is today's outline.
      if (template === null && !first.fillable) return [];
      const drawings = group.map(({ id }) => id);
      const recipe = recipeOf(word, drawings, first.look, first.fillable, library);
      const keys = [...new Set(group.map(({ look }) => look.key))];
      return { recipe, keys, template, colours, source };
    });
  };

  return {
    lookOf,
    entryOf,
    pictureOf,
    categoryOf: (word, id) => entryOf(word, id)?.category ?? NO_CATEGORY,
    recipesOf,
  };
}

/** By a drawing's strokes, which all words that show it share: its areas take a while to find. */
const closedShares = new WeakMap<LibraryDrawing["strokes"], Map<string, number>>();

/** How much of its box a drawing closes in its scene, in percent. */
function closedShare(drawing: LibraryDrawing, template: Template | null): number {
  const setting = { ground: template?.ground ?? "none", floats: template?.floats ?? false };
  const shares = closedShares.get(drawing.strokes) ?? new Map<string, number>();
  closedShares.set(drawing.strokes, shares);
  const key = `${setting.ground} ${setting.floats}`;
  let share = shares.get(key);
  if (share === undefined) {
    share = areasOf(drawing, setting).reduce((sum, { percent }) => sum + percent, 0);
    shares.set(key, share);
  }
  return share;
}

function recipeOf(
  word: string,
  drawings: string[],
  { template, colours }: DrawingLook,
  fillable: boolean,
  library: Library,
): RuleRecipe["recipe"] {
  const [main = "White", second = main] = colours;
  const fills: RecipeFill[] =
    second === main
      ? [{ region: "rest", colour: main }]
      : [
          { region: "largest", colour: main },
          { region: "rest", colour: second },
        ];
  const recipe: RuleRecipe["recipe"] = { word, subject: word, drawings };
  if (fillable) recipe.fills = fills;
  if (template === null) return recipe;

  const [usual = "White", ...others] = template.backgrounds;
  const taken = [main, second];
  const colour = taken.includes(usual)
    ? (others.find((one) => !taken.includes(one)) ?? usual)
    : usual;
  const { ground, horizon } = template;
  recipe.background = { colour };
  if (ground !== undefined) recipe.background.ground = ground;
  if (horizon !== undefined) recipe.background.horizon = horizon;
  if (template.floats === true) recipe.floats = true;

  // No tree beside a tree.
  const isAnother = (part: RecipePart) =>
    part.word === undefined ||
    !library.drawingsOf(part.word).some(({ id }) => drawings.includes(id));
  const props = (template.props ?? []).filter(isAnother);
  const details = (template.details ?? []).filter(isAnother);
  if (props.length > 0) recipe.props = props;
  if (details.length > 0) recipe.details = details;
  return recipe;
}

/** The items in lists of those with the same key; the lists and what is in them in the items' order. */
function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return [...groups.values()];
}
