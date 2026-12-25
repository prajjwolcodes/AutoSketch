// The tables behind the recipes by rule: as committed, and every mistake that they can have.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { categoriesReport } from "./categories-page";
import { loadLibrary } from "./library";
import { borrowed } from "./meanings";
import { makeRules } from "./rules";
import { small } from "./small-tables";
import { drawingKeys, NO_CATEGORY, readTables, tableProblems, type Tables } from "./tables";

const library = loadLibrary();
const tables = readTables(library);
const words = Object.values(tables.words).flat();

describe("the committed tables", { timeout: 60_000 }, () => {
  it("have no problem", () => {
    expect(tableProblems(tables, library)).toEqual([]);
  });

  it("have a colour, or the word none, for all words that are in a category", () => {
    const inOne = Object.entries(tables.words).flatMap(([name, list]) =>
      name === NO_CATEGORY ? [] : list,
    );
    expect(inOne.length).toBeGreaterThanOrEqual(2460);
    for (const word of inOne) expect(tables.colours, word).toHaveProperty([word]);
  });

  it("have an entry for every drawing of every word, so none has to go by its word", () => {
    const rules = makeRules(tables, library);
    const without = words.flatMap((word) =>
      library
        .drawingsOf(word)
        .filter(({ id }) => rules.entryOf(word, id)?.source !== "drawing")
        .map(({ id }) => `${word}: ${id}`),
    );
    expect(without).toEqual([]);
  });

  it("have each word's own pictures in its category: only a borrowed one can be from another", () => {
    const rules = makeRules(tables, library);
    const others = borrowed(tables, library, rules).filter(
      ({ own, picture }) => own.category !== picture.category,
    );
    expect(others.length).toBeGreaterThan(50);
    expect(others.filter(({ word }) => !library.borrows(word))).toEqual([]);
  });

  it("have nothing that the user rejected in the icon review", () => {
    // Words on scripts/icons/review/deny.json.
    for (const word of ["new", "ring", "sunshine"]) {
      expect(words, word).not.toContain(word);
      expect(library.drawingsOf(word), word).toEqual([]);
    }
    const file = new URL("../../icons/review/deny.json", import.meta.url);
    const { icons } = JSON.parse(readFileSync(file, "utf8")) as { icons: string[] };
    const drawings = Object.values(tables.drawings).flatMap((list) => Object.keys(list));
    expect(icons.length).toBeGreaterThan(100);
    expect(drawings.filter((key) => icons.includes(key))).toEqual([]);
  });

  it("are what the report in docs/reports says", () => {
    const file = new URL("../../../docs/reports/categories-m11.md", import.meta.url);
    const report = categoriesReport(tables, library);
    expect(readFileSync(file, "utf8").replaceAll("\r\n", "\n")).toBe(report);
  });
});

describe("drawingKeys", () => {
  it("names an icon by its id, and a doodle by its category too", () => {
    expect(drawingKeys("tabler:cat", null)).toEqual(["tabler:cat"]);
    expect(drawingKeys("123", "bat")).toEqual(["quickdraw:bat/123", "quickdraw:bat"]);
  });
});

describe("tableProblems", { timeout: 30_000 }, () => {
  const problemsOf = (change: (tables: Tables) => void) => {
    const changed = small();
    change(changed);
    return tableProblems(changed, library).join("\n");
  };

  it("finds none in good tables", () => {
    expect(problemsOf(() => undefined)).toBe("");
  });

  it.each<[string, (tables: Tables) => void, string]>([
    ["a word twice", (t) => t.words.none!.push("pig"), '"pig" is in farm and none'],
    ["a word without a drawing", (t) => t.words.farm!.push("xylograph"), "not a library word"],
    ["a rejected word", (t) => t.words.farm!.push("ring"), '"ring" is not a library word'],
    ["a word not normalized", (t) => t.words.farm!.push("Horse"), '"Horse" is not normalized'],
    ["words without a template", (t) => (t.words.zoo = []), "zoo: no template"],
    ["drawings without a template", (t) => (t.drawings.zoo = {}), "zoo: no template"],
    ["a template without words", (t) => delete t.words.farm, "farm: no words"],
    ["a template without drawings", (t) => delete t.drawings.farm, "farm: no drawings"],
    ["no list of the words in none", (t) => delete t.words.none, "none: no words"],
    ["a word without a colour", (t) => delete t.colours.cow, 'colours: nothing for "cow"'],
    ["an unknown colour", (t) => (t.colours.cow = ["Tan" as "Red"]), 'no colour "Tan"'],
    ["no colour", (t) => (t.colours.cow = []), "give one or two colours"],
    ["three colours", (t) => (t.colours.cow = ["Red", "Black", "White"]), "one or two colours"],
    ["a colour that isn't a list", (t) => (t.colours.cow = "Red" as "none"), "one or two colours"],
    ["a colour for no word", (t) => (t.colours.horse = ["Red"]), '"horse" is not in words.json'],
    [
      "a drawing in two categories",
      (t) => (t.drawings.none!["quickdraw:pig"] = "none"),
      "quickdraw:pig is in farm and none",
    ],
    [
      "a drawing that no word shows",
      (t) => (t.drawings.farm!["quickdraw:horse"] = ["Brown"]),
      "farm: no word shows quickdraw:horse",
    ],
    [
      "a doodle that isn't there",
      (t) => (t.drawings.none!["quickdraw:pig/12"] = "none"),
      "none: no word shows quickdraw:pig/12",
    ],
    [
      "an unknown colour of a drawing",
      (t) => (t.drawings.farm!["quickdraw:pig"] = ["Tan" as "Red"]),
      'farm, quickdraw:pig: no colour "Tan"',
    ],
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
    expect(problemsOf(change)).toContain(problem);
  });
});
