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
    const drawings = ["1"];
    const cat = { word: "cat", subject: "cat", drawings };
    const tan = [{ region: "largest", colour: "Tan" }];
    const { recipes, dropped } = sortRecipes(
      [
        cat,
        { word: "gem", subject: "ring", drawings },
        { word: "dog", subject: "dog", drawings, fills: tan },
        // A dog, but which of its drawings?
        { word: "dog", subject: "dog" },
        "a cat",
        null,
      ],
      library,
    );
    expect(recipes).toEqual([cat]);
    expect(dropped).toEqual([
      { word: "gem", problems: ['subject: "ring" is not a library word'] },
      { word: "dog", problems: ['recipe.fills[0].colour: "Tan" is not a palette colour'] },
      {
        word: "dog",
        problems: ["recipe: doesn't name the drawings of its subject that it is for"],
      },
      { word: "#4", problems: ["recipe: not an object"] },
      { word: "#5", problems: ["recipe: not an object"] },
    ]);
  });
});
