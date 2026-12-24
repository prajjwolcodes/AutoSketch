// The committed recipes and parts, and the page made from them.
import { MAX_FILL_SHARE, type Recipe, type RecipePart } from "@autosketch/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { loadLibrary } from "./library";
import { page } from "./page";
import { readParts, readRecipes } from "./read";
import { DRAW_TIME, planScene, render, type Rendered } from "./render";

const WORDS = [
  ...["sun", "tree", "fish", "car", "house", "apple", "cat", "boat", "snowman", "christmas tree"],
  ...["birthday cake", "police car", "beach", "rain", "night", "volcano", "rainbow", "pizza"],
  ...["flower", "bee", "rocket", "island", "campfire", "lighthouse", "ice cream"],
];

const library = loadLibrary();
const parts = readParts(library);
const { recipes, dropped } = readRecipes(library);
const partsOf = ({ props = [], details = [] }: Recipe): RecipePart[] => [...props, ...details];

describe("the committed recipes", () => {
  it("are the 25 words of the prototype, all of them valid", () => {
    expect(dropped).toEqual([]);
    expect(recipes.map(({ word }) => word)).toEqual(WORDS);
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
    expect(
      recipes.filter(({ subject }) => subject === undefined).map(({ word }) => word),
    ).toContain("beach");
  });
});

describe("the preview page", () => {
  let rendered: Rendered[];
  let html: string;
  beforeAll(() => {
    rendered = recipes.map((recipe) => render(recipe, library, parts));
    html = page(rendered, "snowman", new Date("2026-12-24T12:00:00Z"));
  }, 60_000);

  it("shows every scene whole: no fill skipped, no part left out", () => {
    for (const { recipe, rich } of rendered) {
      expect(rich.scene.skipped, recipe.word).toEqual([]);
      expect(rich.scene.missing, recipe.word).toEqual([]);
      expect(
        rich.scene.steps.some(({ tool }) => tool === "fill"),
        recipe.word,
      ).toBe(true);
    }
    expect(MAX_FILL_SHARE).toBeLessThan(0.5);
  });

  it("has every drawing done in the time a usual turn allows, at both speeds", () => {
    for (const { recipe, today, rich } of rendered) {
      for (const speed of ["fast", "natural"] as const) {
        expect(rich.ms[speed], recipe.word).toBeGreaterThan(today.ms[speed]);
        expect(rich.ms[speed], recipe.word).toBeLessThan(DRAW_TIME * 600);
        expect(planScene(rich.scene.steps, DRAW_TIME, speed).droppedStrokes).toBe(0);
      }
    }
  });

  it("puts today's outline next to the rich one, with both times and the skipped fills", () => {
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

  it("says which fills were skipped, and why", () => {
    const [first] = rendered as [Rendered];
    const skipped = {
      what: "sun",
      region: "2nd",
      colour: "Red",
      why: "no closed area there",
    } as const;
    const scene = { ...first.rich.scene, skipped: [skipped], missing: ["ufo: no <drawing>"] };
    const text = page([{ ...first, rich: { ...first.rich, scene } }], "", new Date(0));
    expect(text).toContain("sun, 2nd (Red): not filled, no closed area there");
    expect(text).toContain("ufo: no &lt;drawing&gt;");
    expect(text).toContain("Fills left out: 1.");
  });

  it("asks nothing of the network", () => {
    expect(html).not.toMatch(/https?:\/\/|<script|<link|url\(/);
  });
});
