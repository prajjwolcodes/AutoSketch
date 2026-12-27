// What the API serves scenes from (docs/specs/11-scene-recipes.md §11): as committed, and complete.
import { readdirSync, readFileSync } from "node:fs";
import {
  composeScene,
  PART_BRUSH,
  type LibraryDrawing,
  type Look,
  type Recipe,
  type SceneBucket,
  type SceneIndex,
  type SceneParts,
} from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { loadLibrary } from "./library";
import { readParts } from "./read";
import { currentSceneData, sceneData, sceneFiles, SCENES_DIR } from "./scene-data";

const library = loadLibrary();
const text = (name: string) => readFileSync(new URL(name, SCENES_DIR), "utf8");
const names = readdirSync(SCENES_DIR).filter((name) => name !== "index.json");

describe("the committed scenes", () => {
  // If this fails: pnpm --filter recipes build-data. Every doodle's areas are measured: about 20 s.
  it(
    "are what the committed tables, rejects and drawings give now",
    { timeout: 120_000 },
    async () => {
      const { data, dropped } = await currentSceneData(library);
      expect(dropped).toEqual([]);
      const files = sceneFiles(data);
      expect(files.map(([name]) => name).sort()).toEqual([...names].sort());
      // Not `toEqual`: a difference would print a megabyte.
      expect(files.flatMap(([name, content]) => (content === text(name) ? [] : [name]))).toEqual(
        [],
      );
      expect((JSON.parse(text("index.json")) as SceneIndex).words).toBe(data.words);
    },
  );

  const words = names
    .filter((name) => name !== "parts.json")
    .flatMap((name) => Object.entries((JSON.parse(text(name)) as SceneBucket).words));
  const parts = JSON.parse(text("parts.json")) as SceneParts;

  it("have the drawings of everything around a subject", () => {
    const lacking = new Set<string>();
    for (const [, { byHand = [], byRule = [] }] of words) {
      for (const { props = [], details = [] } of [...byHand, ...byRule]) {
        for (const { word, drawings } of [...props, ...details]) {
          if (word === undefined) continue;
          const ids = (parts.drawings[word] ?? []).map(({ id }) => id);
          const named = drawings ?? parts.looks[word]?.drawings ?? [];
          if (ids.length === 0 || !named.every((id) => ids.includes(id))) lacking.add(word);
        }
      }
    }
    expect([...lacking]).toEqual([]);
  });

  it(
    "look as with the whole library: every recipe by hand, and some by rule",
    { timeout: 60_000 },
    () => {
      const book = readParts(library);
      const byHand = words.flatMap(([word, { byHand = [] }]) =>
        byHand.map((r) => [word, r] as const),
      );
      const byRule = words.flatMap(([word, { byRule = [] }]) =>
        byRule.map((r) => [word, r] as const),
      );
      expect(byHand).toHaveLength(75);
      const some = byRule.filter((_, i) => i % Math.ceil(byRule.length / 25) === 0);
      const compose = (
        recipe: Recipe,
        drawingsOf: (word: string) => readonly LibraryDrawing[],
        looks: Readonly<Record<string, Look>>,
      ) => {
        const size = { width: 400, height: 300, brush: 10, partBrush: PART_BRUSH } as const;
        const { steps, drawing, missing } = composeScene(recipe, {
          ...size,
          library: drawingsOf,
          parts: looks,
        });
        return { steps, drawing, missing };
      };
      for (const [word, recipe] of [...byHand, ...some]) {
        // As the extension has it: the word's own drawings, and what the parts add.
        const served = (part: string) =>
          (parts.drawings[part] ?? []).concat(
            part === recipe.subject ? library.drawingsOf(word) : [],
          );
        expect(compose(recipe, served, parts.looks), word).toEqual(
          compose(recipe, library.drawingsOf, book),
        );
      }
    },
  );
});

describe("sceneData", () => {
  const recipe = (word: string): Recipe => ({ word, subject: word, fills: [] });

  it("has a word's recipes by hand and by rule in its letter's file, sorted", () => {
    const { buckets, words } = sceneData(
      [recipe("cat")],
      new Map([
        ["cow", [recipe("cow")]],
        ["cat", [recipe("cat")]],
        ["bat", [recipe("bat")]],
        ["dog", []],
      ]),
      {},
      library,
    );
    expect(words).toBe(3);
    expect(buckets.map(([name, bucket]) => [name, Object.keys(bucket.words)])).toEqual([
      ["b", ["bat"]],
      ["c", ["cat", "cow"]],
    ]);
    expect(Object.keys(buckets[1]![1].words.cat!)).toEqual(["byHand", "byRule"]);
  });

  it("stops for a word that has no drawing: the API could never draw it (§11)", () => {
    expect(() => sceneData([recipe("xyzzy")], new Map(), {}, library)).toThrow(
      '"xyzzy" has a recipe, but no drawing',
    );
  });
});
