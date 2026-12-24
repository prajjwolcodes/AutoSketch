import { describe, expect, it } from "vitest";
import { loadLibrary } from "./library";
import { sortRecipes } from "./read";

const library = loadLibrary();

describe("the library a recipe may use", () => {
  it("is what the API draws a word with: doodles first, else icons, plurals included", () => {
    expect(library.drawingsOf("cat")).toHaveLength(30);
    expect(library.drawingsOf("cats")).toEqual(library.drawingsOf("cat"));
    expect(library.drawingsOf("Christmas tree").every(({ id }) => /^[a-z-]+:/.test(id))).toBe(true);
    expect(library.isLibraryWord("xylograph")).toBe(false);
  });

  it("leaves out what the user rejected in review", () => {
    // Both words are on scripts/icons/review/deny.json.
    for (const word of ["ring", "sunshine"]) expect(library.isLibraryWord(word), word).toBe(false);
  });
});

describe("sortRecipes", () => {
  it("keeps the good ones and drops the rest, with what is wrong with each", () => {
    const { recipes, dropped } = sortRecipes(
      [
        { word: "cat", subject: "cat" },
        { word: "gem", subject: "ring" },
        { word: "dog", subject: "dog", fills: [{ region: "largest", colour: "Tan" }] },
        "a cat",
        null,
      ],
      library,
    );
    expect(recipes).toEqual([{ word: "cat", subject: "cat" }]);
    expect(dropped).toEqual([
      { word: "gem", problems: ['subject: "ring" is not a library word'] },
      { word: "dog", problems: ['recipe.fills[0].colour: "Tan" is not a palette colour'] },
      { word: "#3", problems: ["recipe: not an object"] },
      { word: "#4", problems: ["recipe: not an object"] },
    ]);
  });
});
