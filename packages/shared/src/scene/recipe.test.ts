import { describe, expect, it } from "vitest";
import { parseRecipe, recipeFor, type Recipe } from "./recipe";

const known = new Set(["sun", "cloud", "tree", "star"]);
const parse = (value: unknown) => parseRecipe(value, (word) => known.has(word));

const good = {
  word: "sun",
  subject: "sun",
  floats: true,
  drawings: ["5088018568314880"],
  fills: [
    { region: "largest", colour: "Yellow" },
    { region: { x: 0.5, y: 0.9 }, colour: "Orange" },
  ],
  line: "Black",
  background: { colour: "Skyblue", ground: "grass", horizon: "water" },
  props: [{ word: "cloud", slot: "sky-left", scale: 1.2, fills: [] }],
  details: [
    { primitive: "sparkle", slot: "around", count: 3, scale: 1 },
    { word: "star", slot: "on-subject", at: { x: 0.2, y: 0.3 }, scale: 0.2, pen: 10 },
  ],
} as const;

describe("parseRecipe", () => {
  it("takes a recipe that uses every field", () => {
    expect(parse(good)).toEqual({ recipe: good, problems: [] });
  });

  it("takes a scene without a subject", () => {
    const summer = {
      word: "summer",
      props: [
        { word: "sun", slot: "main", scale: 1 },
        { primitive: "waves", slot: "around", scale: 1 },
      ],
    };
    expect(parse(summer).problems).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ["not an object", null, "recipe: not an object"],
    ["a list", [], "recipe: not an object"],
    ["a field we don't know", { ...good, tint: "Red" }, 'recipe: unknown field "tint"'],
    ["a word that isn't normalized", { ...good, word: "The Sun" }, "word: "],
    ["no word", { ...good, word: "" }, "word: "],
    [
      "a subject that isn't in the library",
      { ...good, subject: "moon" },
      'subject: "moon" is not a library word',
    ],
    [
      "a subject, but not which of its drawings",
      { word: "sun", subject: "sun" },
      "recipe: doesn't name the drawings of its subject",
    ],
    [
      "a subject and an empty list of drawings",
      { ...good, drawings: [] },
      "doesn't name the drawings",
    ],
    ["neither subject nor props", { word: "sun" }, "recipe: no subject and no props"],
    ["an empty scene", { word: "sun", props: [] }, "recipe: no subject and no props"],
    ["floats that isn't true or false", { ...good, floats: 1 }, "floats: "],
    [
      "a colour outside the palette",
      { ...good, fills: [{ region: "largest", colour: "Teal" }] },
      'recipe.fills[0].colour: "Teal" is not a palette colour',
    ],
    [
      "a region that isn't one",
      { ...good, fills: [{ region: "4th", colour: "Red" }] },
      'recipe.fills[0].region: "4th" is not one of',
    ],
    [
      "a spot far outside the drawing",
      { ...good, fills: [{ region: { x: 3, y: 0 }, colour: "Red" }] },
      "recipe.fills[0].region.x: 3 is not a number from",
    ],
    [
      "a spot with half its numbers",
      { ...good, fills: [{ region: { x: 0.5 }, colour: "Red" }] },
      "recipe.fills[0].region.y: undefined is not a number",
    ],
    ["fills that aren't a list", { ...good, fills: "Red" }, "recipe.fills: not a list"],
    [
      "too many fills",
      { ...good, fills: Array(9).fill({ region: "rest", colour: "Red" }) },
      "recipe.fills: 9 is more than 8",
    ],
    ["a drawing without an id", { ...good, drawings: [""] }, "recipe.drawings[0]: "],
    ["a line colour that isn't one", { ...good, line: "Ink" }, "recipe.line: "],
    [
      "a background colour that isn't one",
      { ...good, background: { colour: "sky" } },
      "background.colour: ",
    ],
    [
      "a ground that isn't one",
      { ...good, background: { colour: "Skyblue", ground: "lava" } },
      'background.ground: "lava" is not one of',
    ],
    [
      "a horizon that isn't one",
      { ...good, background: { colour: "Skyblue", horizon: "hills" } },
      "background.horizon: ",
    ],
  ])("refuses %s", (_, value, problem) => {
    const result = parse(value);
    expect(result.recipe).toBeNull();
    expect(result.problems.join("\n")).toContain(problem);
  });

  const withProp = (prop: unknown) => parse({ ...good, props: [prop] });
  const cloud = { word: "cloud", slot: "sky-left", scale: 1 };
  it.each<[string, unknown, string]>([
    ["a word that isn't in the library", { ...cloud, word: "ufo" }, '"ufo" is not a library word'],
    ["both a word and a primitive", { ...cloud, primitive: "rain" }, "and not both"],
    ["neither", { slot: "sky-left", scale: 1 }, "needs a word or a primitive"],
    [
      "a primitive that isn't one",
      { primitive: "hail", slot: "around", scale: 1 },
      '"hail" is not one of',
    ],
    ["a slot that isn't one", { ...cloud, slot: "left" }, '"left" is not one of'],
    ["the subject's place", { ...cloud, slot: "main" }, `"main" is the subject's place`],
    ["no scale", { word: "cloud", slot: "top" }, "scale: undefined is not a number"],
    ["a scale of nothing", { ...cloud, scale: 0 }, "scale: 0 is not a number from 0.05 to 2"],
    ["a scale too large", { ...cloud, scale: 2.5 }, "scale: 2.5 is not"],
    ["a scale that isn't a number", { ...cloud, scale: NaN }, "scale: "],
    ["copies where one fits", { ...cloud, count: 2 }, 'one part fits in "sky-left"'],
    ["half a copy", { ...cloud, slot: "around", count: 2.5 }, "not a whole number"],
    ["too many copies", { ...cloud, slot: "around", count: 41 }, "count: 41 is not"],
    ["a place in a fixed slot", { ...cloud, at: { x: 0, y: 0 } }, 'is for "on-subject" and "top"'],
    ["a pen the game doesn't have", { ...cloud, pen: 7 }, "pen: 7 is not one of 4, 10, 20, 32, 40"],
    [
      "a bad fill of its own",
      { ...cloud, fills: [{ region: "rest", colour: "?" }] },
      'props[0].fills[0].colour: "?"',
    ],
  ])("refuses a part with %s", (_, prop, problem) => {
    const { recipe, problems } = withProp(prop);
    expect(recipe).toBeNull();
    expect(problems.join("\n")).toContain(problem);
  });

  it("refuses a part on a subject that isn't there", () => {
    const props = [cloud, { word: "star", slot: "on-subject", scale: 0.2 }];
    expect(parse({ word: "sky", props }).problems).toEqual([
      "props[1]: there is no subject to put it on",
    ]);
  });

  it("checks the details like the props", () => {
    expect(parse({ ...good, details: [{ ...cloud, slot: "main" }] }).problems).toEqual([
      `details[0]: "main" is the subject's place`,
    ]);
    expect(parse({ ...good, details: "sparkle" }).problems).toEqual(["details: not a list"]);
  });

  it("names every problem, not just the first", () => {
    const { problems } = parse({ word: "Sun", subject: "ufo", background: { colour: "x" } });
    expect(problems).toHaveLength(4);
  });
});

describe("recipeFor", () => {
  const recipe = (colour: "Gray" | "Brown", ...drawings: string[]): Recipe => ({
    word: "bat",
    subject: "bat",
    drawings,
    fills: [{ region: "rest", colour }],
  });
  const recipes = [recipe("Gray", "flying", "asleep"), recipe("Brown", "for cricket", "asleep")];

  it("is the first recipe that names the drawing, for that drawing alone", () => {
    expect(recipeFor("for cricket", recipes)).toEqual(recipe("Brown", "for cricket"));
    expect(recipeFor("asleep", recipes)).toEqual(recipe("Gray", "asleep"));
    expect(recipes[0]!.drawings, "the recipe itself stays as it is").toHaveLength(2);
  });

  it("is none for a drawing that no recipe names", () => {
    expect(recipeFor("for baseball", recipes)).toBeNull();
    const beach: Recipe = { word: "beach", props: [{ word: "sun", slot: "main", scale: 1 }] };
    expect(recipeFor("flying", [beach])).toBeNull();
  });
});
