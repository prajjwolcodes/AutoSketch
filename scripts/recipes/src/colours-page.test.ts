// The colour review's page: what it says, that it asks nobody for anything, and that what a click rejects
// is what the rules read.
import { parseList } from "@autosketch/icons/review-list";
import { describe, expect, it } from "vitest";
import { drawCard, groupsOf, proposedRules } from "./colour-cards";
import { CLIENT, coloursPage, type ColoursPage } from "./colours-page";
import { REJECTS } from "./rejects";
import { makeRules } from "./rules";
import { small, smallLibrary } from "./small-tables";
import { NO_CATEGORY, type Tables } from "./tables";

const library = smallLibrary({
  pig: { pig: ["1", "2"] },
  hog: { pig: ["1", "2"] },
  cow: ["tabler:cow", "lucide:cow"],
  goat: ["tabler:goat", "lucide:goat"],
  zigzag: ["tabler:zigzag"],
  barn: ["tabler:barn"],
});
const tables: Tables = {
  ...small(),
  drawings: {
    farm: {
      "quickdraw:pig": ["Pink"],
      "tabler:cow": ["White", "Black"],
      "lucide:cow": "none",
      "tabler:goat": ["Brown"],
      "lucide:goat": ["Brown"],
    },
    [NO_CATEGORY]: { "tabler:zigzag": "none" },
  },
  words: { farm: ["hog", "pig", "cow", "goat"], [NO_CATEGORY]: ["zigzag"] },
  colours: { hog: ["Pink"], pig: ["Pink"], cow: "none", goat: ["Brown"] },
};
const rules = proposedRules(tables, library);
const cards = groupsOf(tables, library, rules)
  .filter(({ category }) => category !== NO_CATEGORY)
  .map((group) => drawCard(group, rules, library, {}, () => "PICTURE"));

const pageOf = (change: Partial<ColoursPage> = {}) =>
  coloursPage({
    cards,
    categories: ["farm", NO_CATEGORY],
    none: ["zigzag"],
    byHand: new Set(["pig"]),
    rejects: tables.rejects,
    generatedAt: new Date(0),
    ...change,
  });

/** The page's rows as its script reads them. */
const rowsOf = (html: string) =>
  [...html.matchAll(/<div class="row"([^>]*)>([^]*?)<\/div>\s*<\/div>/g)].map(
    ([, tag = "", body = ""]) => ({
      ...Object.fromEntries(
        [...tag.matchAll(/data-([a-z-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]),
      ),
      pictures: [...body.matchAll(/data-key="([^"]*)"/g)].map(([, key]) => key),
    }),
  ) as {
    keys: string;
    colours: string;
    scene: string;
    pictures: string[];
    [name: string]: unknown;
  }[];

describe("the colour review's page", () => {
  it("has a card for each group of words, with their pictures, and names those without one", () => {
    const html = pageOf();
    expect(html).toContain("4 words on 3 cards with 6 pictures, by category");
    expect(html).toContain('<article class="card" data-words="hog|pig"');
    expect(html).toContain("<h3>hog, pig <small>by hand: pig</small></h3>");
    expect(html.match(/<img /g)).toHaveLength(6);
    expect(html).toContain("because they stay outlines: zigzag.");
    expect(html).toContain('<option value="farm">farm (3)</option>');
    expect(html).not.toContain(`<option value="${NO_CATEGORY}">`);
  });

  it("says which words have a picture from another category", () => {
    const [first, ...others] = cards;
    const html = pageOf({ cards: [{ ...first!, elsewhere: ["starfish (space)"] }, ...others] });
    expect(html.match(/picture from another category: starfish \(space\)/g)).toHaveLength(1);
    expect(html).toContain(
      '<option value="elsewhere">a picture from another category (1)</option>',
    );
    expect(pageOf()).not.toContain("picture from another category:");
  });

  it("can show only what may need a look", () => {
    const html = pageOf();
    expect(html).toContain('<option value="pair">two colours (1)</option>');
    expect(html).toContain(
      '<option value="white">white, because no colour is obvious (1)</option>',
    );
    expect(html).toContain('<option value="two">pictures of two things (0)</option>');
    expect(html).toMatch(/data-words="cow" data-is="pair white"/);
  });

  it("asks nobody for anything: no address, no file, every picture in the page", () => {
    const html = pageOf();
    expect(html).not.toMatch(/https?:\/\/|<link|@import|url\(/);
    for (const [, source = ""] of html.matchAll(/src="([^"]*)"/g)) {
      expect(source).toMatch(/^data:image\/png;base64,/);
    }
  });

  it("escapes what it shows", () => {
    const [card] = cards;
    const odd = { ...card!, words: ['<b>"x"</b>'], elsewhere: ["<i>"] };
    const rejects = { version: 1 as const, colours: ["</script><b>"], scenes: [] };
    const html = pageOf({ cards: [odd], none: ["<u>"], rejects });
    expect(html).not.toMatch(/<b>"x"|<i>\W|<u>|<\/script><b>/);
    expect(html).toContain("&lt;b&gt;&quot;x&quot;&lt;/b&gt;");
    expect(html).toContain("\\u003c/script>");
  });

  it("has a script that parses, and keeps its own draft and file", () => {
    const [, script = ""] = /<script>([^]*)<\/script>/.exec(pageOf()) ?? [];
    expect(() => new Function(script)).not.toThrow();
    expect(script).toContain(JSON.stringify(CLIENT.draft));
    expect(CLIENT.draft).not.toBe("autosketch-review-draft");
    expect([CLIENT.folder, CLIENT.file].join("/")).toBe("scripts/recipes/review/rejects.json");
  });
});

describe("what a click rejects", () => {
  const rows = rowsOf(pageOf());
  const words = ["cow", "cow", "goat", "pig"];
  const idOf = (key: string) => key.replace(/^quickdraw:[^/]*\//, "");
  const looks = (
    word: string,
    picture: string,
    rejects: { colours?: string[]; scenes?: string[] },
  ) => {
    const list = parseList(REJECTS, { version: 1, colours: [], scenes: [], ...rejects });
    const look = makeRules({ ...tables, rejects: list }, library).lookOf(word, idOf(picture));
    if (look === null) return "today's outline";
    const colours = look.colours.join(" and ").toLowerCase();
    return look.template === null ? `${colours}, nothing around it` : colours;
  };

  it("is on the page once for each recipe", () => {
    expect(rows.map(({ keys, colours, scene }) => [keys, colours, scene])).toEqual([
      ["tabler:cow", "White + Black", "farm"],
      ["lucide:cow", "White", "farm"],
      ["tabler:goat|lucide:goat", "Brown", "farm"],
      ["quickdraw:pig", "Pink", "farm"],
    ]);
    expect(rows[3]?.pictures).toEqual(["quickdraw:pig/1", "quickdraw:pig/2"]);
  });

  it("gives, for a row's colours or its scene, what the row says", () => {
    rows.forEach((row, i) => {
      // As the page's script writes them.
      const colours = row.keys.split("|").map((key) => `${key} = ${row.colours}`);
      const scenes = row.keys.split("|").map((key) => `${key} = ${row.scene}`);
      for (const picture of row.pictures) {
        const now = (rejects: Parameters<typeof looks>[2]) => looks(words[i]!, picture, rejects);
        expect(now({ colours }), picture).toBe(row["without-colours"]);
        expect(now({ scenes }), picture).toBe(row["without-scene"]);
        expect(now({ colours, scenes }), picture).toBe(row["without-both"]);
      }
    });
  });

  it("is only that picture for a click on it", () => {
    const [first = "", second = ""] = rows[3]!.pictures;
    const colours = [`${first} = ${rows[3]!.colours}`];
    expect(looks("pig", first, { colours })).toBe("white");
    expect(looks("pig", second, { colours })).toBe("pink");
  });
});
