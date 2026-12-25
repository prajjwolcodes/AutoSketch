// Words with pictures of two things, and words that share a picture with another word.
import { describe, expect, it } from "vitest";
import { borrowed, isTwoThings, splitWords } from "./meanings";
import { makeRules } from "./rules";
import { small, smallLibrary } from "./small-tables";
import { NO_CATEGORY, type Tables } from "./tables";

const words = {
  bat: { bat: ["1", "2", "3"] },
  vampire: { bat: ["1", "2", "3"] },
  dracula: { bat: ["1", "2", "3"] },
  hut: ["tabler:hut", "lucide:hut"],
  spade: ["tabler:spade", "game-icons:spade"],
  pig: { pig: ["1", "2"] },
  piglet: { pig: ["1", "2"] },
  "piggy bank": { pig: ["1", "2"] },
};
const library = smallLibrary(words, ["dracula", "piglet", "piggy bank"]);

/** Two categories, and the words above in them. */
const tables = (): Tables => {
  const { templates, ...rest } = small();
  const [farm] = templates;
  return {
    ...rest,
    templates: [farm!, { ...farm!, name: "town" }],
    drawings: {
      farm: { "quickdraw:bat": ["Gray"], "quickdraw:pig": ["Pink"], "lucide:hut": ["Brown"] },
      town: {
        "quickdraw:bat/3": ["Brown"],
        "tabler:hut": ["Red"],
        "game-icons:spade": ["Light Gray"],
      },
      [NO_CATEGORY]: { "tabler:spade": "none" },
    },
    words: {
      farm: ["bat", "vampire", "dracula", "pig", "piglet"],
      town: ["hut", "spade", "piggy bank"],
      [NO_CATEGORY]: [],
    },
    colours: {
      bat: ["Gray"],
      vampire: ["Gray"],
      dracula: ["Gray"],
      pig: ["Pink"],
      piglet: ["White"],
      hut: ["Red"],
      spade: ["Light Gray"],
      "piggy bank": ["Pink"],
    },
  };
};
const rules = makeRules(tables(), library);

describe("splitWords", () => {
  it("finds every word with drawings in two categories; words with the same drawings go together", () => {
    expect(splitWords(tables(), library, rules).two).toEqual([
      {
        words: ["bat", "vampire"],
        places: [
          { category: "farm", drawings: ["1", "2"], doodles: true },
          { category: "town", drawings: ["3"], doodles: true },
        ],
      },
      {
        words: ["hut"],
        places: [
          { category: "town", drawings: ["tabler:hut"], doodles: false },
          { category: "farm", drawings: ["lucide:hut"], doodles: false },
        ],
      },
    ]);
  });

  it("and on their own those with a drawing in a category and another in none", () => {
    expect(splitWords(tables(), library, rules).partly).toEqual([
      {
        words: ["spade"],
        places: [
          { category: NO_CATEGORY, drawings: ["tabler:spade"], doodles: false },
          { category: "town", drawings: ["game-icons:spade"], doodles: false },
        ],
      },
    ]);
    expect(isTwoThings([NO_CATEGORY, "town", "town"])).toBe(false);
    expect(isTwoThings([NO_CATEGORY, "town", "farm"])).toBe(true);
  });

  it("leaves out a word that borrows its picture: it has the word's own scene", () => {
    const names = (borrowers: string[]) => {
      const some = smallLibrary(words, borrowers);
      const { two } = splitWords(tables(), some, makeRules(tables(), some));
      return two.flatMap((split) => split.words);
    };
    expect(names(["dracula"])).toEqual(["bat", "vampire", "hut"]);
    expect(names([])).toEqual(["bat", "dracula", "vampire", "hut"]);
  });

  it("doesn't mind what was rejected: the drawings still show what they show", () => {
    const rejected = tables();
    rejected.rejects.scenes.push("quickdraw:bat/3 = town");
    const { two } = splitWords(rejected, library, makeRules(rejected, library));
    expect(two.map(({ words }) => words)).toEqual([["bat", "vampire"], ["hut"]]);
  });
});

describe("borrowed", () => {
  it("finds the words whose picture is in another category or has other colours than the word", () => {
    const pig = { category: "farm", colours: ["Pink"] };
    expect(borrowed(tables(), library, rules)).toEqual([
      { word: "piggy bank", own: { category: "town", colours: ["Pink"] }, picture: pig },
      { word: "piglet", own: { category: "farm", colours: ["White"] }, picture: pig },
    ]);
  });

  it("compares with a drawing in the word's own category, if there is one", () => {
    const red = tables();
    red.colours.spade = ["Red"];
    const spade = borrowed(red, library, makeRules(red, library)).find(
      ({ word }) => word === "spade",
    );
    // Not with the first, which is in none.
    expect(spade?.picture).toEqual({ category: "town", colours: ["Light Gray"] });
  });

  it("leaves out a word if one of its drawings is what the word says", () => {
    // The first drawing of a spade is in none, and the second where the word is.
    const words = borrowed(tables(), library, rules).map(({ word }) => word);
    expect(words).not.toContain("spade");
    expect(words).not.toContain("hut");
    // Two in the same category with other colours: the second has the word's.
    const second = tables();
    second.drawings.town!["lucide:hut"] = ["Orange"];
    delete second.drawings.farm!["lucide:hut"];
    const found = (colour: "Orange" | "White") => {
      second.colours.hut = [colour];
      return borrowed(second, library, makeRules(second, library)).find(
        (one) => one.word === "hut",
      );
    };
    expect(found("Orange")).toBeUndefined();
    expect(found("White")?.picture).toEqual({ category: "town", colours: ["Red"] });
  });
});
