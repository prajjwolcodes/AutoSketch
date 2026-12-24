// Scene recipes (docs/specs/11-scene-recipes.md §2): what a word's rich drawing is made of, and the
// check that every recipe must pass, written by hand or made by rule.
import { normalizeWord } from "../words/normalize";
import { isColourName, type ColourName } from "./palette";

export const SLOTS = [
  "sky-left",
  "sky-right",
  "top",
  "ground-left",
  "ground-right",
  "on-subject",
  "around",
  "main",
] as const;
/** Where a part goes (§4). `main` is the subject's own place, for a scene without a subject. */
export type Slot = (typeof SLOTS)[number];

export const GROUNDS = ["grass", "sand", "water", "road", "floor", "snow", "none"] as const;
export type Ground = (typeof GROUNDS)[number];

export const PRIMITIVES = ["waves", "rain", "snow", "motion-lines", "sparkle", "dots"] as const;
/** Simple marks that we draw ourselves (§4). */
export type Primitive = (typeof PRIMITIVES)[number];

/** The game's brush presets, for a part's line. */
export const PENS = [4, 10, 20, 32, 40] as const;

/** A place in a drawing's own box: 0, 0 is its top left, 1, 1 its bottom right. */
export type Spot = { x: number; y: number };

/** A closed area: by size, every one not filled yet, or the one at or nearest to a spot. */
export type RegionName = "largest" | "2nd" | "3rd" | "rest" | Spot;

export type RecipeFill = { region: RegionName; colour: ColourName };

/**
 * How a library word is drawn: which of its drawings, in what order of preference, and its colours.
 * Only the drawings named; without a list, any.
 */
export type Look = { drawings?: string[]; fills?: RecipeFill[]; line?: ColourName };

export type RecipePart = Look & {
  slot: Slot;
  /** 1 fills the slot. On the subject: the part's size as a share of the subject's. */
  scale: number;
  /** How many; only `around` and `on-subject` take more than one. */
  count?: number;
  /** On the subject: where its middle goes. On top of it: `x` says where it stands. */
  at?: Spot;
  pen?: (typeof PENS)[number];
} & ({ word: string; primitive?: undefined } | { primitive: Primitive; word?: undefined });

export type Recipe = Look & {
  /** The word it draws, normalized. */
  word: string;
  /**
   * A library word; `drawings` says which of its drawings the recipe is for. Without a subject the scene
   * is its props, the first of them counting as the subject.
   */
  subject?: string;
  /** The subject is in the air or under water: in the middle, not standing on the ground. */
  floats?: boolean;
  background?: { colour: ColourName; ground?: Ground; horizon?: Ground };
  props?: RecipePart[];
  details?: RecipePart[];
};

/** The most of each that a recipe may have. */
export const RECIPE_LIMITS = { fills: 8, props: 8, details: 8, drawings: 30, count: 40 } as const;

const LOOK_KEYS = ["drawings", "fills", "line"];
const RECIPE_KEYS = ["word", "subject", "floats", "background", "props", "details", ...LOOK_KEYS];
const PART_KEYS = ["word", "primitive", "slot", "scale", "count", "at", "pen", ...LOOK_KEYS];

type Fields = Record<string, unknown>;

/**
 * Checks a recipe from a file or a rule. `isLibraryWord` says whether a word has a drawing (and
 * isn't rejected). Gives every problem found, in words; none means `recipe` is safe to draw.
 */
export function parseRecipe(
  value: unknown,
  isLibraryWord: (word: string) => boolean,
): { recipe: Recipe; problems: [] } | { recipe: null; problems: string[] } {
  const problems: string[] = [];
  const say = (where: string, problem: string) => void problems.push(`${where}: ${problem}`);

  const fieldsOf = (where: string, input: unknown, allowed: readonly string[]): Fields | null => {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      say(where, "not an object");
      return null;
    }
    for (const key of Object.keys(input)) {
      if (!allowed.includes(key)) say(where, `unknown field "${key}"`);
    }
    return input as Fields;
  };
  const colour = (where: string, input: unknown) => {
    if (!isColourName(input)) say(where, `${JSON.stringify(input)} is not a palette colour`);
  };
  const oneOf = (where: string, input: unknown, allowed: readonly unknown[]) => {
    if (!allowed.includes(input))
      say(where, `${JSON.stringify(input)} is not one of ${allowed.join(", ")}`);
  };
  const libraryWord = (where: string, input: unknown) => {
    if (typeof input !== "string" || !isLibraryWord(input)) {
      say(where, `${JSON.stringify(input)} is not a library word`);
    }
  };
  const spot = (where: string, input: unknown) => {
    const fields = fieldsOf(where, input, ["x", "y"]);
    if (fields === null) return;
    for (const axis of ["x", "y"]) number(`${where}.${axis}`, fields[axis], -0.5, 1.5);
  };
  const number = (where: string, input: unknown, min: number, max: number) => {
    if (typeof input !== "number" || !(input >= min && input <= max)) {
      say(where, `${JSON.stringify(input)} is not a number from ${min} to ${max}`);
    }
  };
  const list = (
    where: string,
    input: unknown,
    most: number,
    each: (at: string, item: unknown) => void,
  ) => {
    if (input === undefined) return;
    if (!Array.isArray(input)) return say(where, "not a list");
    if (input.length > most) say(where, `${input.length} is more than ${most}`);
    input.forEach((item, i) => each(`${where}[${i}]`, item));
  };
  const look = (where: string, fields: Fields) => {
    list(`${where}.drawings`, fields.drawings, RECIPE_LIMITS.drawings, (at, id) => {
      if (typeof id !== "string" || id === "") say(at, "not a drawing's id");
    });
    list(`${where}.fills`, fields.fills, RECIPE_LIMITS.fills, (at, item) => {
      const fill = fieldsOf(at, item, ["region", "colour"]);
      if (fill === null) return;
      if (typeof fill.region === "object") spot(`${at}.region`, fill.region);
      else oneOf(`${at}.region`, fill.region, ["largest", "2nd", "3rd", "rest"]);
      colour(`${at}.colour`, fill.colour);
    });
    if (fields.line !== undefined) colour(`${where}.line`, fields.line);
  };
  const part = (hasSubject: boolean) => (where: string, item: unknown) => {
    const fields = fieldsOf(where, item, PART_KEYS);
    if (fields === null) return;
    if ((fields.word === undefined) === (fields.primitive === undefined)) {
      say(where, "needs a word or a primitive, and not both");
    } else if (fields.word !== undefined) libraryWord(`${where}.word`, fields.word);
    else oneOf(`${where}.primitive`, fields.primitive, PRIMITIVES);
    oneOf(`${where}.slot`, fields.slot, SLOTS);
    if (hasSubject && fields.slot === "main") say(where, `"main" is the subject's place`);
    if (!hasSubject && fields.slot === "on-subject") say(where, "there is no subject to put it on");
    number(`${where}.scale`, fields.scale, 0.05, 2);
    if (fields.count !== undefined) {
      number(`${where}.count`, fields.count, 1, RECIPE_LIMITS.count);
      if (!Number.isInteger(fields.count)) say(`${where}.count`, "not a whole number");
      if (fields.slot !== "around" && fields.slot !== "on-subject") {
        say(`${where}.count`, `one part fits in "${String(fields.slot)}"`);
      }
    }
    if (fields.at !== undefined) {
      spot(`${where}.at`, fields.at);
      if (fields.slot !== "on-subject" && fields.slot !== "top") {
        say(`${where}.at`, `is for "on-subject" and "top" only`);
      }
    }
    if (fields.pen !== undefined) oneOf(`${where}.pen`, fields.pen, PENS);
    look(where, fields);
  };

  const recipe = fieldsOf("recipe", value, RECIPE_KEYS);
  if (recipe !== null) {
    const { word, subject, background, props } = recipe;
    if (typeof word !== "string" || word === "" || normalizeWord(word) !== word) {
      say("word", `${JSON.stringify(word)} is not a normalized word`);
    }
    if (subject !== undefined) {
      libraryWord("subject", subject);
      // One word can have pictures of two things: a bat that flies, and one for cricket.
      if (!Array.isArray(recipe.drawings) || recipe.drawings.length === 0) {
        say("recipe", "doesn't name the drawings of its subject that it is for");
      }
    } else if (!Array.isArray(props) || props.length === 0)
      say("recipe", "no subject and no props");
    if (recipe.floats !== undefined && typeof recipe.floats !== "boolean") {
      say("floats", "not true or false");
    }
    look("recipe", recipe);
    if (background !== undefined) {
      const fields = fieldsOf("background", background, ["colour", "ground", "horizon"]);
      if (fields !== null) {
        colour("background.colour", fields.colour);
        for (const key of ["ground", "horizon"]) {
          if (fields[key] !== undefined) oneOf(`background.${key}`, fields[key], GROUNDS);
        }
      }
    }
    list("props", props, RECIPE_LIMITS.props, part(subject !== undefined));
    list("details", recipe.details, RECIPE_LIMITS.details, part(subject !== undefined));
  }
  if (problems.length > 0) return { recipe: null, problems };
  return { recipe: value as Recipe, problems: [] };
}

/**
 * A word's recipe for one of its drawings: the first that names it, for that drawing alone. Null if none
 * does, and the drawing stays an outline. Another picture of the word never gets this one's scene.
 */
export function recipeFor(drawing: string, recipes: readonly Recipe[]): Recipe | null {
  const recipe = recipes.find(({ drawings }) => drawings?.includes(drawing));
  return recipe === undefined ? null : { ...recipe, drawings: [drawing] };
}
