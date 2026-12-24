// Recipes by rule: the committed tables, and what comes out of them.
import { readFileSync } from "node:fs";
import { parseRecipe, type LibraryDrawing } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { categoriesPage, categoriesReport, surroundings } from "./categories-page";
import { loadLibrary, type Library } from "./library";
import { readParts } from "./read";
import { render } from "./render";
import {
  NO_CATEGORY,
  readTables,
  ruleRecipe,
  tableProblems,
  templateOf,
  type Tables,
} from "./rules";

const library = loadLibrary();
const tables = readTables(library);
const rule = (word: string, change: Partial<Tables> = {}) =>
  ruleRecipe(word, { ...tables, ...change }, library);

/** A small set of tables, to change one thing at a time. */
const small = (): Tables => ({
  templates: [
    {
      name: "farm",
      about: "farm animals",
      backgrounds: ["Skyblue", "Mint"],
      ground: "grass",
      props: [{ word: "barn", slot: "ground-left", scale: 1 }],
      examples: ["pig"],
    },
  ],
  words: { farm: ["cow", "pig"], none: ["zigzag"] },
  colours: { pig: ["Pink"] },
});

describe("the committed tables", { timeout: 30_000 }, () => {
  it("have no problem", () => {
    expect(tableProblems(tables, library)).toEqual([]);
  });

  it("have nothing that the user rejected in review", () => {
    // Words on scripts/icons/review/deny.json.
    const words = Object.values(tables.words).flat();
    for (const word of ["new", "ring", "sunshine"]) {
      expect(words, word).not.toContain(word);
      expect(rule(word, { colours: { [word]: ["Yellow"] } }), word).toBeNull();
    }
  });

  it("are what the report in docs/reports says", () => {
    const file = new URL("../../../docs/reports/categories-m11.md", import.meta.url);
    expect(readFileSync(file, "utf8").replaceAll("\r\n", "\n")).toBe(categoriesReport(tables));
  });
});

describe("tableProblems", () => {
  const problemsOf = (change: (tables: Tables) => void) => {
    const changed = small();
    change(changed);
    return tableProblems(changed, library);
  };

  it("finds none in good tables", () => {
    expect(problemsOf(() => undefined)).toEqual([]);
  });

  it.each<[string, (tables: Tables) => void, string]>([
    ["a word twice", (t) => t.words.none!.push("pig"), '"pig" is in farm and none'],
    ["a word without a drawing", (t) => t.words.farm!.push("xylograph"), "not a library word"],
    ["a rejected word", (t) => t.words.farm!.push("ring"), '"ring" is not a library word'],
    ["a word not normalized", (t) => t.words.farm!.push("Horse"), '"Horse" is not normalized'],
    ["words without a template", (t) => (t.words.zoo = []), "zoo: no template"],
    ["a template without words", (t) => delete t.words.farm, "farm: no words"],
    ["no list of the words in none", (t) => delete t.words.none, "none: no words"],
    ["an unknown colour", (t) => (t.colours.cow = ["Tan" as "Red"]), 'no colour "Tan"'],
    ["no colour", (t) => (t.colours.cow = []), "give one or two colours"],
    ["three colours", (t) => (t.colours.cow = ["Red", "Black", "White"]), "one or two colours"],
    ["a colour for no word", (t) => (t.colours.xylograph = ["Red"]), '"xylograph" is not a'],
    ["a bad usual colour", (t) => (t.templates[0]!.colours = ["Tan" as "Red"]), 'no colour "Tan"'],
    ["one background", (t) => (t.templates[0]!.backgrounds = ["Mint"]), "needs two backgrounds"],
    ["a bad background", (t) => (t.templates[0]!.backgrounds[1] = "Tan" as "Red"), '"Tan"'],
    ["a bad ground", (t) => (t.templates[0]!.ground = "lava" as "sand"), 'ground: "lava"'],
    ["a bad horizon", (t) => (t.templates[0]!.horizon = "lava" as "sand"), 'horizon: "lava"'],
    ["a prop without a drawing", (t) => (t.templates[0]!.props![0]!.word = "ufos ufo"), "ufos ufo"],
    ["a prop in a bad place", (t) => (t.templates[0]!.props![0]!.slot = "main"), "subject's place"],
    ["an example of elsewhere", (t) => (t.templates[0]!.examples = ["zigzag"]), "isn't in it"],
    ["no example", (t) => (t.templates[0]!.examples = []), "no example"],
  ])("finds %s", (_, change, problem) => {
    expect(problemsOf(change).join("\n")).toContain(problem);
  });
});

// Each looks through all of a word's drawings, which takes a slow computer seconds.
describe("ruleRecipe", { timeout: 30_000 }, () => {
  it("gives a word with a category and a colour both", () => {
    const recipe = ruleRecipe("pig", small(), library);
    expect(recipe).toMatchObject({
      word: "pig",
      subject: "pig",
      fills: [{ region: "rest", colour: "Pink" }],
      background: { colour: "Skyblue", ground: "grass" },
      props: [{ word: "barn", slot: "ground-left", scale: 1 }],
    });
  });

  it("leaves the subject white if its colour isn't known: the background would show in it", () => {
    expect(ruleRecipe("cow", small(), library)?.fills).toEqual([
      { region: "rest", colour: "White" },
    ]);
  });

  it("uses the category's usual colour for a word without its own", () => {
    const usual = small();
    usual.templates[0]!.colours = ["Beige"];
    expect(ruleRecipe("cow", usual, library)?.fills).toEqual([{ region: "rest", colour: "Beige" }]);
    expect(ruleRecipe("pig", usual, library)?.fills).toEqual([{ region: "rest", colour: "Pink" }]);
  });

  it("puts the main colour in the largest area and the second in the others", () => {
    expect(rule("cow", { colours: { cow: ["Brown", "White"] } })?.fills).toEqual([
      { region: "largest", colour: "Brown" },
      { region: "rest", colour: "White" },
    ]);
  });

  it("gives a word with only a colour no surroundings", () => {
    const recipe = ruleRecipe("zigzag", { ...small(), colours: { zigzag: ["Red"] } }, library);
    expect(recipe).not.toBeNull();
    expect(Object.keys(recipe!).sort()).not.toContain("background");
    expect(recipe).not.toHaveProperty("props");
  });

  it("gives a word with neither no recipe, whether it is in `none` or in no list", () => {
    expect(ruleRecipe("zigzag", small(), library)).toBeNull();
    expect(ruleRecipe("horse", small(), library)).toBeNull();
    expect(templateOf("zigzag", small())).toBeNull();
    expect(ruleRecipe("constructor", small(), library)).toBeNull();
  });

  it("gives a word without a drawing no recipe", () => {
    const words = { farm: ["xylograph"], none: [] };
    expect(ruleRecipe("xylograph", { ...small(), words }, library)).toBeNull();
  });

  it("takes the other background where the first is one of the subject's colours", () => {
    const colourOf = (...list: Tables["colours"][string]) =>
      ruleRecipe("pig", { ...small(), colours: { pig: list } }, library)?.background?.colour;
    expect(colourOf("Red")).toBe("Skyblue");
    expect(colourOf("Skyblue")).toBe("Mint");
    expect(colourOf("Red", "Skyblue")).toBe("Mint");
  });

  it("keeps the usual background if the subject has both of them", () => {
    const colours = { pig: ["Mint" as const, "Skyblue" as const] };
    const recipe = ruleRecipe("pig", { ...small(), colours }, library);
    expect(recipe?.background?.colour).toBe("Skyblue");
  });

  it("puts nothing beside a drawing that has the same picture", () => {
    const words = (recipe: ReturnType<typeof rule>) =>
      [...(recipe?.props ?? []), ...(recipe?.details ?? [])].map(({ word }) => word);
    expect(words(rule("cactus"))).not.toContain("cactus");
    expect(words(rule("cactus"))).toContain("pyramid");
    expect(words(rule("star"))).not.toContain("star");
    expect(words(rule("star"))).toContain("planet");
  });

  describe("which drawings", () => {
    /** A square whose upper part, `closed` of it, is closed; the rest is open. */
    const partly = (closed: number, i: number): LibraryDrawing => ({
      id: `${i}: ${closed}`,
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
    const drawingsFor = (...closed: number[]) => {
      const fake: Library = {
        isLibraryWord: () => true,
        drawingsOf: (word) => (word === "thing" ? closed.map(partly) : []),
      };
      const own: Tables = { templates: [], words: { none: [] }, colours: { thing: ["Red"] } };
      return ruleRecipe("thing", own, fake);
    };

    it("passes over those that close less than half of what the best does", () => {
      expect(drawingsFor(60, 20, 90, 35, 70)?.drawings).toEqual(["0: 60", "2: 90", "4: 70"]);
    });

    it("passes over those that close next to nothing, and then colours nothing", () => {
      expect(drawingsFor(17, 9)?.drawings).toEqual(["0: 17"]);
      expect(drawingsFor(9, 8)).toEqual({ word: "thing", subject: "thing" });
    });
  });

  it("takes horizon and floating from the template", () => {
    const beach = small();
    Object.assign(beach.templates[0]!, { ground: "sand", horizon: "water", floats: true });
    const recipe = ruleRecipe("pig", beach, library);
    expect(recipe).toMatchObject({
      floats: true,
      background: { ground: "sand", horizon: "water" },
    });
    expect(rule("cow")).not.toHaveProperty("floats");
    expect(rule("cow")?.background).not.toHaveProperty("horizon");
  });

  it("takes only what is in the colour table itself for a colour", () => {
    const any: Library = { ...library, isLibraryWord: () => true };
    expect(ruleRecipe("constructor", small(), any)).toBeNull();
  });

  it("names up to 8 drawings with something to fill, in the library's order", () => {
    const ids = library.drawingsOf("star").map(({ id }) => id);
    const { drawings = [] } = rule("star") ?? {};
    expect(drawings.length).toBeGreaterThan(1);
    expect(drawings.length).toBeLessThanOrEqual(8);
    expect(drawings).toEqual(ids.filter((id) => drawings.includes(id)));
  });

  it("gives what passes the recipe check, for the examples of every category", () => {
    for (const { name, examples } of tables.templates) {
      const { problems } = parseRecipe(rule(examples[0]!), library.isLibraryWord);
      expect(problems, name).toEqual([]);
    }
  }, 120_000);
});

describe("the categories page", () => {
  it("shows each category's template, words and examples, and the words in none", () => {
    const few = small();
    const recipe = ruleRecipe("pig", few, library)!;
    const rendered = render(recipe, library, readParts(library));
    const examples = new Map([["farm", [{ recipe, rendered, coloured: "table" as const }]]]);
    const html = categoriesPage(few, examples, new Date(0));
    expect(html).toContain("2 drawable words are in a category, and 1 are in none");
    expect(html).toContain('<section id="farm">');
    expect(html).toContain("Skyblue (Mint if the subject is Skyblue)");
    expect(html).toContain("barn (left)");
    expect(html).toContain("<b>pig</b>: own colours");
    expect(html).toContain("cow, pig");
    expect(html.slice(html.indexOf(`<section id="${NO_CATEGORY}">`))).toContain("zigzag");
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).not.toMatch(/https?:\/\/|<script|<link|url\(/);
  });

  it("says in words what stands around, and that nothing does", () => {
    expect(surroundings({ ...small().templates[0]!, props: [] })).toBe("nothing");
    expect(
      surroundings({
        ...small().templates[0]!,
        details: [{ primitive: "motion-lines", slot: "around", scale: 1, count: 3 }],
      }),
    ).toBe("barn (left), 3 × motion lines (around it)");
  });
});
