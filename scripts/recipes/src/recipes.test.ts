// The committed recipes and parts, and the page made from them.
import {
  MAX_FILL_SHARE,
  planScene,
  seededRandom,
  type Recipe,
  type RecipePart,
} from "@autosketch/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { loadLibrary } from "./library";
import { page } from "./page";
import { readParts, readRecipes, recipeFiles } from "./read";
import { DRAW_TIME, render, type Rendered } from "./render";

const PROTOTYPE = [
  ...["sun", "tree", "fish", "car", "house", "apple", "cat", "boat", "snowman", "christmas tree"],
  ...["birthday cake", "police car", "beach", "rain", "night", "volcano", "rainbow", "pizza"],
  ...["flower", "bee", "rocket", "island", "campfire", "lighthouse", "ice cream"],
];
/** The 50 most picked words that have a drawing (spec 11 §8a). */
const BATCH_1 = [
  ...["cigarette", "lighter", "abs", "trash", "hamburger", "mailbox", "milk", "skateboarder"],
  ...["sunrise", "watermelon", "corn", "eggplant", "keyboard", "murderer", "bullet", "camera"],
  ...["eyelash", "fireball", "mcdonalds", "money", "mustache", "planet", "television", "cupcake"],
  ...["kfc", "orange", "police", "skeleton", "teacher", "broken heart", "bunny", "cameraman"],
  ...["cell phone", "cola", "computer", "devil", "egg", "fish bowl", "fried chicken", "garbage"],
  ...["lollipop", "milkshake", "mirror", "pickaxe", "punching bag", "soccer", "toilet paper"],
  ...["weapon", "wheelchair", "airpods"],
];

const library = loadLibrary();
const parts = readParts(library);
const { recipes, dropped } = readRecipes(library);
const partsOf = ({ props = [], details = [] }: Recipe): RecipePart[] => [...props, ...details];

describe("the committed recipes", () => {
  it("are all valid, and no word has two", () => {
    expect(dropped).toEqual([]);
    expect(new Set(recipes.map(({ word }) => word)).size).toBe(recipes.length);
  });

  it("are the 25 words of the prototype and the 50 of batch 1", () => {
    const wordsOf = (file: string) => readRecipes(library, [file]).recipes.map(({ word }) => word);
    expect(recipeFiles()).toEqual(["batch-1", "prototype"]);
    expect(wordsOf("prototype")).toEqual(PROTOTYPE);
    expect(wordsOf("batch-1")).toEqual(BATCH_1);
    expect(BATCH_1).toHaveLength(50);
  });

  it("name only drawings that the library has", () => {
    for (const recipe of recipes) {
      const used = [{ word: recipe.subject, drawings: recipe.drawings }, ...partsOf(recipe)];
      for (const { word, drawings = [] } of used) {
        const ids = library.drawingsOf(word ?? "").map(({ id }) => id);
        for (const id of drawings) expect(ids, `${recipe.word}: ${word}`).toContain(id);
      }
    }
  });

  it("include scenes without a subject of their own", () => {
    const words = recipes.filter(({ subject }) => subject === undefined).map(({ word }) => word);
    expect(words).toContain("beach");
    expect(words).toContain("sunrise");
  });
});

// One test a word, so that a slow computer has time for each.
describe("every scene is whole, and in time at both speeds", () => {
  it.each(recipes.map((recipe) => [recipe.word, recipe] as const))(
    "%s",
    (_, recipe) => {
      const { today, rich } = render(recipe, library, parts);
      expect(rich.scene.skipped).toEqual([]);
      expect(rich.scene.missing).toEqual([]);
      expect(rich.scene.steps.some(({ tool }) => tool === "fill")).toBe(true);
      for (const speed of ["fast", "natural"] as const) {
        expect(rich.ms[speed]).toBeGreaterThan(today.ms[speed]);
        expect(rich.ms[speed]).toBeLessThan(DRAW_TIME * 600);
        const time = { secondsLeft: DRAW_TIME, speed, random: seededRandom(1) };
        expect(planScene(rich.scene.steps, time).droppedStrokes).toBe(0);
      }
    },
    20_000,
  );

  it("with a limit for one fill of less than half the canvas", () => {
    expect(MAX_FILL_SHARE).toBeLessThan(0.5);
  });
});

describe("the preview page", () => {
  let rendered: Rendered[];
  let html: string;
  beforeAll(() => {
    rendered = recipes
      .filter(({ word }) => ["snowman", "christmas tree", "cola"].includes(word))
      .map((recipe) => render(recipe, library, parts));
    html = page("Batch 9", rendered, "snowman", new Date("2026-12-24T12:00:00Z"));
  }, 60_000);

  it("puts today's outline next to the rich one, with both times and the skipped fills", () => {
    expect(rendered).toHaveLength(3);
    expect(html).toContain("Batch 9: 3 words, before and after");
    for (const { recipe, today, rich } of rendered) {
      const start = html.indexOf(`<section id="${recipe.word.replaceAll(" ", "-")}">`);
      expect(start, recipe.word).toBeGreaterThan(0);
      const section = html.slice(start, html.indexOf("</section>", start));
      expect(section.match(/<img /g)).toHaveLength(2);
      expect(section).toContain(`Today: <b>${(today.ms.fast / 1000).toFixed(1)} s</b>`);
      expect(section).toContain(`Rich: <b>${(rich.ms.fast / 1000).toFixed(1)} s</b>`);
      expect(section).toContain("Skipped fills: none");
    }
  });

  it("shows the example with less time, and leaves that out if it isn't there", () => {
    expect(html).toContain('<section id="time">');
    const without = page("Batch 9", rendered.slice(-1), "xylograph", new Date(0));
    expect(without).not.toContain('<section id="time">');
  });

  it("says which fills were skipped, and why", () => {
    const [first] = rendered as [Rendered];
    const skipped = {
      what: "sun",
      region: "2nd",
      colour: "Red",
      why: "no closed area there",
    } as const;
    const scene = { ...first.rich.scene, skipped: [skipped], missing: ["ufo: no <drawing>"] };
    const text = page("One", [{ ...first, rich: { ...first.rich, scene } }], "", new Date(0));
    expect(text).toContain("sun, 2nd (Red): not filled, no closed area there");
    expect(text).toContain("ufo: no &lt;drawing&gt;");
    expect(text).toContain("Fills left out: 1.");
  });

  it("asks nothing of the network", () => {
    expect(html).not.toMatch(/https?:\/\/|<script|<link|url\(/);
  });
});
