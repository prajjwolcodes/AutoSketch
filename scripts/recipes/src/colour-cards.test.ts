// What the colour review shows: which words share a card, and what is drawn on it.
import { COLOURS, type GameCanvas, type Stroke } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { drawCard, groupsOf, proposedRules, type Group } from "./colour-cards";
import { makeRules } from "./rules";
import { small, smallLibrary } from "./small-tables";
import { NO_CATEGORY, type Tables } from "./tables";

const words = {
  pig: { pig: ["1", "2"] },
  hog: { pig: ["1", "2"] },
  "piggy bank": { pig: ["1", "2"] },
  cow: ["tabler:cow", "lucide:cow"],
  spade: ["tabler:spade", "game-icons:spade"],
  hut: ["tabler:hut"],
  cabin: ["tabler:hut"],
  zigzag: ["tabler:zigzag"],
  barn: ["tabler:barn"],
};
const library = smallLibrary(words, ["hog", "piggy bank"]);

const tables = (change: (tables: Tables) => void = () => undefined): Tables => {
  const { templates, ...rest } = small();
  const [farm] = templates;
  const made: Tables = {
    ...rest,
    templates: [farm!, { ...farm!, name: "town", ground: "road" }],
    drawings: {
      farm: { "quickdraw:pig": ["Pink"], "tabler:cow": ["White", "Black"], "lucide:cow": "none" },
      town: { "game-icons:spade": ["Light Gray"] },
      [NO_CATEGORY]: { "tabler:spade": "none", "tabler:zigzag": "none" },
    },
    words: {
      farm: ["pig", "hog", "cow"],
      town: ["spade", "piggy bank", "hut", "cabin"],
      [NO_CATEGORY]: ["zigzag"],
    },
    colours: {
      pig: ["Pink"],
      // In the same category, so its picture isn't one of something else.
      hog: ["White"],
      cow: ["White", "Black"],
      spade: ["Light Gray"],
      "piggy bank": ["Pink"],
      hut: ["Red"],
      cabin: ["Brown"],
    },
  };
  change(made);
  return made;
};
const groups = (made = tables()) => groupsOf(made, library, makeRules(made, library));

describe("groupsOf", () => {
  it("puts words with the same drawings on one card, in the categories' order and by name", () => {
    expect(groups().map(({ category, words }) => [category, words])).toEqual([
      ["farm", ["cow"]],
      ["farm", ["pig", "hog"]],
      // No entry for their drawing: each word says something else of it.
      ["town", ["cabin"]],
      ["town", ["hut"]],
      // The pig's picture, in the scene of the word.
      ["town", ["piggy bank"]],
      ["town", ["spade"]],
      [NO_CATEGORY, ["zigzag"]],
    ]);
  });

  it("goes by the first drawing that is in a category: a spade's first is in none", () => {
    expect(groups().find(({ words }) => words.includes("spade"))?.category).toBe("town");
  });

  it("says which words are drawn with a picture from another category, and from which", () => {
    expect(groups().flatMap(({ elsewhere }) => elsewhere)).toEqual(["piggy bank (farm)"]);
  });
});

describe("drawCard", () => {
  /** The colour in the middle of the canvas, where the drawing is. */
  const middle = ({ width, height, data }: GameCanvas) => {
    const at = ((height / 2) * width + width / 2) * 4;
    const rgb = [...data.slice(at, at + 3)].join();
    return Object.entries(COLOURS).find(([, colour]) => colour.join() === rgb)?.[0] ?? rgb;
  };
  const card = (word: string, made = tables(), rules = proposedRules(made, library)) => {
    const group = groups(made).find(({ words }) => words.includes(word))!;
    return drawCard(group, rules, library, {}, middle);
  };

  it("has a row for each recipe, with every drawing that it names, drawn from it", () => {
    const { rows, drawings, outlines, twoMeanings } = card("pig");
    expect(rows).toEqual([
      {
        keys: ["quickdraw:pig"],
        category: "farm",
        colours: ["Pink"],
        source: "drawing",
        fillable: true,
        instead: {
          colours: "white",
          scene: "pink, nothing around it",
          both: "today's outline",
        },
        pictures: [
          { key: "quickdraw:pig/1", png: "Pink", skipped: "" },
          { key: "quickdraw:pig/2", png: "Pink", skipped: "" },
        ],
      },
    ]);
    expect({ drawings, outlines, twoMeanings }).toEqual({
      drawings: 2,
      outlines: [],
      twoMeanings: false,
    });
  });

  it("draws each picture from its own drawing", () => {
    // The second one with a post down its middle.
    const post: Stroke = [
      [100, 100],
      [0, 200],
    ];
    const changed = {
      ...library,
      drawingsOf: (word: string) =>
        library
          .drawingsOf(word)
          .map(({ id, strokes }, i) => ({ id, strokes: i === 1 ? [...strokes, post] : strokes })),
    };
    const [group] = groups().filter(({ words }) => words.includes("pig"));
    const { rows } = drawCard(group!, proposedRules(tables(), changed), changed, {}, middle);
    expect(rows.flatMap(({ pictures }) => pictures.map(({ png }) => png))).toEqual([
      "Pink",
      "Black",
    ]);
  });

  it("has a row for each of a word's looks", () => {
    const { rows } = card("cow");
    expect(rows.map(({ keys, colours, source }) => [keys, colours, source])).toEqual([
      [["tabler:cow"], ["White", "Black"], "drawing"],
      [["lucide:cow"], ["White"], "white"],
    ]);
    expect(rows.flatMap(({ pictures }) => pictures.map(({ png }) => png))).toEqual([
      "White",
      "White",
    ]);
  });

  it("names the icons that stay outlines", () => {
    const { rows, outlines, twoMeanings } = card("spade");
    expect(rows.map(({ keys }) => keys)).toEqual([["game-icons:spade"]]);
    expect({ outlines, twoMeanings }).toEqual({ outlines: ["tabler:spade"], twoMeanings: false });
  });

  it("says when drawings are of two things, each with its own row", () => {
    const made = tables((t) => (t.drawings.town!["quickdraw:pig/2"] = ["Brown"]));
    const { rows, twoMeanings } = card("pig", made);
    expect(twoMeanings).toBe(true);
    expect(rows.map(({ category, colours }) => [category, colours])).toEqual([
      ["farm", ["Pink"]],
      ["town", ["Brown"]],
    ]);
  });

  it("says why a picture lacks something", () => {
    const made = tables((t) => (t.templates[0]!.props![0]!.word = "shed"));
    expect(card("pig", made).rows[0]?.pictures[0]?.skipped).toBe("shed: no drawing");
  });

  it("still shows what was rejected, so that it can be undone", () => {
    const made = tables((t) => t.rejects.colours.push("quickdraw:pig = Pink"));
    expect(card("pig", made).rows[0]?.colours).toEqual(["Pink"]);
    // What is drawn meanwhile is what the row says.
    const [now] = makeRules(made, library).recipesOf("pig");
    expect(now?.colours.join().toLowerCase()).toBe(card("pig", made).rows[0]?.instead.colours);
  });

  it("has no row for a word that stays an outline", () => {
    const nothing: Group = { words: ["zigzag"], category: NO_CATEGORY, elsewhere: [] };
    expect(drawCard(nothing, proposedRules(tables(), library), library, {}, middle)).toMatchObject({
      rows: [],
      outlines: ["tabler:zigzag"],
    });
  });
});
