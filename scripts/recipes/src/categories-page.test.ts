// The categories as a page with pictures, and as the report in docs/reports.
import { describe, expect, it } from "vitest";
import { categoriesPage, categoriesReport, surroundings, wordsShown } from "./categories-page";
import { drawExamples } from "./examples";
import { small, smallLibrary } from "./small-tables";
import { NO_CATEGORY, type Tables } from "./tables";

const words = {
  pig: { pig: ["1", "2"] },
  piglet: { pig: ["1", "2"] },
  "piggy bank": { pig: ["1", "2"] },
  cow: ["tabler:cow"],
  spade: ["game-icons:spade", "tabler:spade"],
  zigzag: ["tabler:zigzag"],
  barn: ["tabler:barn"],
  bat: { bat: ["1", "2", "3", "4", "5", "6"] },
};
const library = smallLibrary(words, ["piglet", "piggy bank"]);
const [farm] = small().templates;
const tables: Tables = {
  ...small(),
  templates: [farm!, { ...farm!, name: "town", about: "houses", examples: ["bat"] }],
  drawings: {
    farm: {
      "quickdraw:pig": ["Pink"],
      "tabler:cow": "none",
      "game-icons:spade": ["Gray"],
      "quickdraw:bat": ["Gray"],
    },
    town: { "quickdraw:bat/6": ["Red"] },
    [NO_CATEGORY]: { "tabler:spade": "none", "tabler:zigzag": "none" },
  },
  words: {
    farm: ["bat", "cow", "pig", "piglet", "spade"],
    town: ["piggy bank"],
    [NO_CATEGORY]: ["zigzag"],
  },
  colours: { bat: ["Gray"], cow: "none", pig: ["Pink"], piglet: ["White"], spade: ["Gray"] },
};

describe("wordsShown", () => {
  it("counts a word where its first drawing belongs, or itself if it borrows the drawing", () => {
    expect([...wordsShown(tables, library)]).toEqual([
      ["farm", ["bat", "cow", "pig", "piglet", "spade"]],
      ["town", ["piggy bank"]],
      [NO_CATEGORY, ["zigzag"]],
    ]);
  });
});

describe("the categories page", () => {
  it("shows each category's template, words and examples, and the words in none", () => {
    const examples = drawExamples(tables, library, {});
    const html = categoriesPage(tables, library, examples, new Date(0));
    expect(html).toContain(
      "6 drawable words start with a drawing that is in a category, and 1 with",
    );
    expect(html).toContain('<section id="farm">');
    expect(html).toContain("Skyblue (Mint if the subject is Skyblue)");
    expect(html).toContain("barn (left)");
    expect(html).toContain("<b>pig</b>: own colours");
    expect(html).toContain("bat, cow, pig, piglet, spade");
    expect(html.slice(html.indexOf(`<section id="${NO_CATEGORY}">`))).toContain("zigzag");
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).not.toMatch(/https?:\/\/|<script|<link|url\(/);
  });

  it("says in words what stands around, and that nothing does", () => {
    const [farm] = small().templates;
    expect(surroundings({ ...farm!, props: [] })).toBe("nothing");
    const lines = { primitive: "motion-lines", slot: "around", scale: 1, count: 3 } as const;
    expect(surroundings({ ...farm!, details: [lines] })).toBe(
      "barn (left), 3 × motion lines (around it)",
    );
  });
});

describe("the report", () => {
  const report = categoriesReport(tables, library);

  it("has a row for each category, and the words in none", () => {
    expect(report).toContain("- **6 drawable words** in 2 categories, and 1 in none");
    expect(report).toContain(
      "| **farm** | 5 | farm animals; pig | Skyblue / Mint | grass | barn (left) |",
    );
    expect(report).toContain("**None (1), outline only:** zigzag.");
  });

  it("lists every word with drawings in two categories, and which drawing is in which", () => {
    const [, two = "", partly = ""] =
      /\n1 words, 1 rows\.([^]*)\nOnly some([^]*)\n## /.exec(report) ?? [];
    expect(two).toContain("| **bat** | 5 doodles: farm; 1 doodle (`6`): town |");
    expect(two).not.toContain("spade");
    expect(partly).toContain("| **spade** | `game-icons:spade`: farm; `tabler:spade`: none |");
  });

  it("lists the words drawn with a picture from another category", () => {
    expect(report).toContain("\n1 words. The scene is the word's own");
    expect(report).toContain("| piggy bank | town | farm |");
    expect(report).toContain("has the same drawing: piglet (pink, not white).");
  });
});
