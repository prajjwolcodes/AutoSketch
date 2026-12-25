// Recipes by rule: what comes out of the tables for a drawing, and which drawings get one.
import { parseRecipe, recipeFor, type LibraryDrawing } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { loadLibrary, type Library } from "./library";
import { makeRules, type RuleRecipe } from "./rules";
import { small, smallLibrary } from "./small-tables";
import { drawingKeys, NO_CATEGORY, readTables, type Tables } from "./tables";

const library = loadLibrary();
const tables = readTables(library);
const committed = makeRules(tables, library);

/** A word's recipes by the small tables, changed. */
const made = (word: string, change: (tables: Tables) => void = () => undefined) => {
  const changed = small();
  change(changed);
  return makeRules(changed, library).recipesOf(word);
};
const first = (...args: Parameters<typeof made>) => made(...args)[0]?.recipe;
const fillsOf = (recipes: readonly RuleRecipe[]) => recipes.map(({ recipe }) => recipe.fills);

/** Each looks through a word's drawings, which takes a slow computer seconds. */
const SLOW = { timeout: 30_000 };

describe("one recipe", SLOW, () => {
  it("has the category's scene and the drawing's colours", () => {
    const [one, ...others] = made("pig");
    expect(others).toEqual([]);
    expect(one?.recipe).toMatchObject({
      word: "pig",
      subject: "pig",
      fills: [{ region: "rest", colour: "Pink" }],
      background: { colour: "Skyblue", ground: "grass" },
      props: [{ word: "barn", slot: "ground-left", scale: 1 }],
    });
    expect(one?.recipe).not.toHaveProperty("floats");
    expect(one).toMatchObject({ keys: ["quickdraw:pig"], colours: ["Pink"], source: "drawing" });
  });

  it("puts the main colour in the largest area and the second in the others", () => {
    const recipe = first("pig", (t) => (t.drawings.farm!["quickdraw:pig"] = ["Brown", "White"]));
    expect(recipe?.fills).toEqual([
      { region: "largest", colour: "Brown" },
      { region: "rest", colour: "White" },
    ]);
  });

  it("without a colour has the category's usual one, else white: the background would show", () => {
    const none = (t: Tables) => (t.drawings.farm!["quickdraw:pig"] = "none");
    expect(made("pig", none)[0]).toMatchObject({ colours: ["White"], source: "white" });
    const usual = made("pig", (t) => {
      none(t);
      t.templates[0]!.colours = ["Beige"];
    });
    expect(usual[0]).toMatchObject({ colours: ["Beige"], source: "category" });
    const own = made("pig", (t) => (t.templates[0]!.colours = ["Beige"]));
    expect(own[0]).toMatchObject({ colours: ["Pink"], source: "drawing" });
  });

  it("takes the other background where the first is one of the subject's colours", () => {
    const behind = (...colours: ("Red" | "Skyblue" | "Mint")[]) =>
      first("pig", (t) => (t.drawings.farm!["quickdraw:pig"] = colours))?.background?.colour;
    expect(behind("Red")).toBe("Skyblue");
    expect(behind("Skyblue")).toBe("Mint");
    expect(behind("Red", "Skyblue")).toBe("Mint");
    expect(behind("Mint", "Skyblue"), "both are the subject's").toBe("Skyblue");
  });

  it("takes horizon and floating from the template", () => {
    const beach = { ground: "sand", horizon: "water", floats: true } as const;
    expect(first("pig", (t) => Object.assign(t.templates[0]!, beach))).toMatchObject({
      floats: true,
      background: { ground: "sand", horizon: "water" },
    });
  });

  it("puts nothing beside a drawing that has the same picture", () => {
    const around = (word: string) => {
      const { props = [], details = [] } = committed.recipesOf(word)[0]?.recipe ?? {};
      return [...props, ...details].map((part) => part.word);
    };
    expect(around("cactus")).not.toContain("cactus");
    expect(around("cactus")).toContain("pyramid");
    expect(around("star")).not.toContain("star");
    expect(around("star")).toContain("planet");
  });
});

describe("a drawing's own entry goes first", SLOW, () => {
  const drawings = library.drawingsOf("pig");
  const [one, two] = drawings.map(({ id }) => id) as [string, string];
  const key = (id: string) => drawingKeys(id, "pig")[0];

  it("so a doodle of something else has its own scene and colours, and the others keep theirs", () => {
    const recipes = made("pig", (t) => (t.drawings.none![key(two)] = ["Gray"]));
    expect(recipes).toHaveLength(2);
    const other = recipes.find(({ keys }) => keys.includes(key(two)));
    expect(other?.recipe).toEqual({
      word: "pig",
      subject: "pig",
      drawings: [two],
      fills: [{ region: "rest", colour: "Gray" }],
    });
    const pigs = recipes.find((recipe) => recipe !== other);
    expect(pigs?.recipe.drawings).not.toContain(two);
    expect(pigs?.recipe.background?.colour).toBe("Skyblue");
  });

  it("so two drawings with the same colours still have two recipes if one belongs elsewhere", () => {
    const recipes = made("pig", (t) => (t.drawings.none![key(two)] = ["Pink"]));
    expect(recipes.map(({ template, colours }) => [template?.name, colours])).toEqual([
      ["farm", ["Pink"]],
      [undefined, ["Pink"]],
    ]);
  });

  it("and the word's only for a drawing that has none", () => {
    const byWord = made("cow", (t) => (t.colours.cow = ["Brown", "White"]));
    expect(byWord[0]).toMatchObject({ colours: ["Brown", "White"], source: "word" });
    expect(byWord[0]?.template?.name).toBe("farm");
    expect(byWord[0]?.keys).toEqual(["quickdraw:cow"]);
    const own = made("cow", (t) => {
      t.colours.cow = ["Brown", "White"];
      t.drawings.farm!["quickdraw:cow"] = ["Black"];
    });
    expect(own[0]).toMatchObject({ colours: ["Black"], source: "drawing" });
    // An entry that says "no obvious colour" is an entry.
    const none = made("cow", (t) => {
      t.colours.cow = ["Brown", "White"];
      t.drawings.farm!["quickdraw:cow"] = "none";
    });
    expect(none[0]).toMatchObject({ colours: ["White"], source: "white" });
  });

  it("but a borrowed picture is put where the word belongs: a starfish drawn as a star, in the sea", () => {
    const [star] = committed.recipesOf("star");
    const [starfish] = committed.recipesOf("starfish");
    expect(star?.template?.name).toBe("space");
    expect(starfish?.template?.name).toBe("sea");
    // The colours stay the picture's, as do the drawings.
    expect(tables.colours.starfish).not.toEqual(star?.colours);
    expect(starfish).toMatchObject({ colours: star?.colours, keys: star?.keys, source: "drawing" });
    expect(starfish?.recipe.drawings).toEqual(star?.recipe.drawings);
  });

  it("all of a borrowing word's drawings, also those of something else", () => {
    const words = { mouse: { mouse: ["1", "2"] }, jerry: { mouse: ["1", "2"] } };
    const library = smallLibrary(words, ["jerry"]);
    const { templates, ...rest } = small();
    const [farm] = templates;
    const rules = makeRules(
      {
        ...rest,
        templates: ["farm", "desk", "room"].map((name) => ({ ...farm!, name })),
        drawings: {
          farm: { "quickdraw:mouse": ["Gray"] },
          desk: { "quickdraw:mouse/2": ["White"] },
          room: {},
          [NO_CATEGORY]: {},
        },
        words: { farm: ["mouse"], desk: [], room: ["jerry"], [NO_CATEGORY]: [] },
        colours: { mouse: ["Gray"], jerry: ["Brown"] },
      },
      library,
    );
    const looks = (word: string) =>
      rules.recipesOf(word).map(({ template, colours }) => [template?.name, ...colours]);
    expect(looks("mouse")).toEqual([
      ["farm", "Gray"],
      ["desk", "White"],
    ]);
    expect(looks("jerry")).toEqual([
      ["room", "Gray"],
      ["room", "White"],
    ]);
    // What the picture itself shows is still known.
    expect(rules.categoryOf("jerry", "2")).toBe("room");
    expect(rules.pictureOf("jerry", "2")?.category).toBe("desk");
  });

  it("switching pictures never gives a scene of something else", () => {
    // Each of the words with two meanings that the user named or that we found, every drawing of it.
    const meanings: [string, string, string][] = [
      ["bat", "6000013987545088", "sport"],
      ["mouse", "6140038179979264", "electronics"],
      ["blackberry", "4528936467824640", "electronics"],
      ["nail", "5056929044889600", "body"],
      ["nut", "tabler:nut", "workshop"],
      ["nut", "lucide:nut", "vegetable"],
      ["school", "tabler:school", "school"],
      ["school", "lucide:school", "town"],
      ["cricket", "fluent-emoji-high-contrast:cricket", "insect"],
      ["cricket", "tabler:cricket", "sport"],
    ];
    for (const [word, id, category] of meanings)
      expect(committed.categoryOf(word, id), `${word}, ${id}`).toBe(category);

    for (const word of new Set(meanings.map(([word]) => word))) {
      const recipes = committed.recipesOf(word);
      let drawn = 0;
      for (const { id } of library.drawingsOf(word)) {
        const recipe = recipeFor(
          id,
          recipes.map((one) => one.recipe),
        );
        if (recipe === null) continue;
        drawn += 1;
        const look = committed.lookOf(word, id);
        const template = tables.templates.find(
          ({ name }) => name === committed.categoryOf(word, id),
        );
        expect(template?.backgrounds, `${word}, ${id}`).toContain(recipe.background?.colour);
        expect(recipe.background?.ground, `${word}, ${id}`).toBe(template?.ground);
        if (recipe.fills !== undefined)
          expect(recipe.fills.map(({ colour }) => colour)).toEqual(look?.colours);
      }
      expect(drawn, word).toBeGreaterThan(1);
      expect(recipes.length, word).toBeGreaterThan(1);
    }
    expect(library.drawingsOf("pig")[0]?.id).toBe(one);
  });
});

describe("no recipe", SLOW, () => {
  it("for a word with neither a category nor a colour, or without a drawing", () => {
    expect(made("zigzag")).toEqual([]);
    expect(made("horse"), "in no table").toEqual([]);
    expect(made("constructor")).toEqual([]);
    expect(made("xylograph", (t) => t.words.farm!.push("xylograph"))).toEqual([]);
  });

  it("for a word on the user's reject list, whatever the tables say", () => {
    for (const word of ["new", "ring", "sunshine"]) {
      const entries = (t: Tables) => {
        t.words.farm!.push(word);
        t.colours[word] = ["Yellow"];
      };
      expect(made(word, entries), word).toEqual([]);
    }
  });

  it("but one with only a colour is coloured, with nothing around it", () => {
    const circle = first("circle", (t) => (t.drawings.none!["quickdraw:circle"] = ["Red"]));
    expect(circle?.fills).toEqual([{ region: "rest", colour: "Red" }]);
    expect(circle).not.toHaveProperty("background");
    expect(circle).not.toHaveProperty("props");
    // Nothing closed to put it in: that would be today's outline.
    expect(made("line", (t) => (t.drawings.none!["quickdraw:line"] = ["Red"]))).toEqual([]);
  });
});

describe("what the user rejected", SLOW, () => {
  const reject =
    (list: "colours" | "scenes", ...entries: string[]) =>
    (t: Tables) => {
      t.rejects[list].push(...entries);
    };

  it("never comes back: without its colours a drawing gets the usual ones, or white", () => {
    const rejected = reject("colours", "quickdraw:pig = Pink");
    expect(made("pig", rejected)[0]).toMatchObject({ colours: ["White"], source: "white" });
    const usual = (t: Tables) => {
      rejected(t);
      t.templates[0]!.colours = ["Beige"];
    };
    expect(made("pig", usual)[0]).toMatchObject({ colours: ["Beige"], source: "category" });
  });

  it("another colour for the same drawing can still be tried", () => {
    const recipes = made("pig", (t) => {
      reject("colours", "quickdraw:pig = Red", "quickdraw:pig = Pink + White")(t);
    });
    expect(recipes[0]).toMatchObject({ colours: ["Pink"], source: "drawing" });
  });

  it("leaves today's outline if white is rejected too", () => {
    const both = reject("colours", "quickdraw:pig = Pink", "quickdraw:pig = White");
    expect(made("pig", both)).toEqual([]);
  });

  it("without its scene a drawing keeps its own colours, on white; without colours it is an outline", () => {
    const rejected = reject("scenes", "quickdraw:pig = farm");
    const recipe = first("pig", rejected);
    expect(recipe?.fills).toEqual([{ region: "rest", colour: "Pink" }]);
    expect(recipe).not.toHaveProperty("background");
    const colourless = (t: Tables) => {
      rejected(t);
      t.drawings.farm!["quickdraw:pig"] = "none";
      t.templates[0]!.colours = ["Beige"];
    };
    expect(made("pig", colourless)).toEqual([]);
    expect(first("pig", reject("scenes", "quickdraw:pig = town"))).toHaveProperty("background");
  });

  it("can be one doodle; the others stay as they are, and no new one comes in for it", () => {
    const before = first("pig")!.drawings;
    const [, second = ""] = before;
    const recipes = made("pig", reject("colours", `quickdraw:pig/${second} = Pink`));
    expect(recipes.map(({ colours }) => colours)).toEqual([["Pink"], ["White"]]);
    expect(recipes[1]?.recipe.drawings).toEqual([second]);
    expect(recipes.flatMap(({ recipe }) => recipe.drawings).sort()).toEqual([...before].sort());
  });

  it("asks what more rejects would do, without changing anything", () => {
    const rules = makeRules(small(), library);
    const { id } = library.drawingsOf("pig")[0]!;
    const more = { version: 1, colours: ["quickdraw:pig = Pink"], scenes: [] } as const;
    const asked = { ...more, colours: [...more.colours], scenes: [] };
    expect(rules.lookOf("pig", id, asked)?.colours).toEqual(["White"]);
    expect(rules.lookOf("pig", id)?.colours).toEqual(["Pink"]);
  });
});

describe("which drawings", SLOW, () => {
  /** A square whose upper part, `closed` of it in percent, is closed; the rest is open. */
  const partly = (closed: number, i: number): LibraryDrawing => ({
    id: `${i}${closed}`,
    strokes: [
      [
        [0, 200, 200, 0, 0],
        [0, 0, closed * 2, closed * 2, 0],
      ],
      [
        [0, 0],
        [0, 200],
      ],
    ],
  });
  /** Two posts and a beam: only the ground's line closes it. */
  const gate: LibraryDrawing = {
    id: "7",
    strokes: [
      [
        [0, 0, 200, 200],
        [200, 0, 0, 200],
      ],
    ],
  };
  const recipesFor = (
    quickdraw: string | null,
    closed: (number | LibraryDrawing)[],
    own: Tables["drawings"] = {},
    rejectedScenes: string[] = [],
  ) => {
    const drawings = closed.map((one, i) => (typeof one === "number" ? partly(one, i) : one));
    const fake: Library = {
      isLibraryWord: () => true,
      drawingsOf: (word) => (word === "thing" ? drawings : []),
      quickdrawOf: () => quickdraw,
      borrows: () => false,
    };
    const only: Tables = {
      ...small(),
      drawings: { ...own },
      words: { farm: ["thing"], none: [] },
      colours: { thing: ["Red"] },
      rejects: { version: 1, colours: [], scenes: rejectedScenes },
    };
    return makeRules(only, fake)
      .recipesOf("thing")
      .map(({ recipe }) => [recipe.drawings, recipe.fills !== undefined]);
  };

  it("doodles that close at least half of what the best does", () => {
    expect(recipesFor("thing", [60, 20, 90, 35, 70])).toEqual([[["060", "290", "470"], true]]);
  });

  it("doodles that close more than next to nothing; if none does, the first, uncoloured", () => {
    // Inside their lines 14% and 9.5% of the box: the second has more than half of the first's.
    expect(recipesFor("thing", [17, 12])).toEqual([[["017"], true]]);
    expect(recipesFor("thing", [0, 0])).toEqual([[["00", "10"], false]]);
  });

  it("what the ground's line closes counts, where the drawing stands on one", () => {
    expect(recipesFor("thing", [gate, 60])).toEqual([[["7", "160"], true]]);
    // On white there is no ground, so the gate has nothing to colour.
    const onWhite = ["quickdraw:thing/7 = farm"];
    expect(recipesFor("thing", [gate, 60], {}, onWhite)).toEqual([[["160"], true]]);
  });

  it("8 doodles at most, in the library's order", () => {
    const twelve = Array<number>(12).fill(60);
    const [[drawings] = []] = recipesFor("thing", twelve);
    expect(drawings).toEqual(twelve.slice(0, 8).map((closed, i) => `${i}${closed}`));
    const none = Array<number>(12).fill(0);
    expect(recipesFor("thing", none)[0]?.[0]).toHaveLength(8);
  });

  it("every icon, coloured if it closes anything", () => {
    expect(recipesFor(null, [90, 4, 0])).toEqual([
      [["090", "14"], true],
      [["20"], false],
    ]);
  });

  it("every doodle that has an entry of its own", () => {
    const own: Tables["drawings"] = { farm: { "quickdraw:thing/120": ["Green"] }, none: {} };
    expect(recipesFor("thing", [60, 20, 70], own)).toEqual([
      [["060", "270"], true],
      [["120"], true],
    ]);
  });

  it("the same 8 when one of them gets an entry of its own: no ninth comes in for it", () => {
    const own: Tables["drawings"] = { farm: { "quickdraw:thing/260": ["Green"] }, none: {} };
    const recipes = recipesFor("thing", Array<number>(12).fill(60), own);
    expect(recipes).toEqual([
      [["060", "160", "360", "460", "560", "660", "760"], true],
      [["260"], true],
    ]);
  });
});

describe("the committed tables' recipes", SLOW, () => {
  it("pass the recipe check, for an example of every category", () => {
    // One drawing for each word: finding the areas in all 30 doodles would take half a minute.
    const one = { ...library, drawingsOf: (word: string) => library.drawingsOf(word).slice(0, 1) };
    const rules = makeRules(tables, one);
    for (const { name, examples } of tables.templates) {
      const recipes = rules.recipesOf(examples[0]!);
      expect(recipes.length, name).toBeGreaterThan(0);
      for (const { recipe } of recipes) {
        expect(parseRecipe(recipe, library.isLibraryWord).problems, name).toEqual([]);
      }
    }
  });
});

it("fills are the same for all of a recipe's drawings", SLOW, () => {
  expect(fillsOf(committed.recipesOf("bat"))).toEqual([
    [{ region: "rest", colour: "Gray" }],
    [{ region: "rest", colour: "Dark Beige" }],
  ]);
});
