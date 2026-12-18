import { describe, expect, it } from "vitest";
import { resolveCategory, type AliasTable } from "./resolve";

/** Real category names from categories.txt, chosen to exercise each rule. */
const CATEGORIES = [
  "apple",
  "axe",
  "bicycle",
  "bus",
  "car",
  "cat",
  "dog",
  "firetruck",
  "horse",
  "hot dog",
  "house",
  "ice cream",
  "lion",
  "pants",
  "police car",
  "rabbit",
  "spider",
  "t-shirt",
  "teddy-bear",
  "The Eiffel Tower",
  "The Mona Lisa",
];

const TABLE: AliasTable = {
  aliases: {
    "fire truck": "firetruck",
    "eiffel tower": "The Eiffel Tower",
    "mona lisa": "The Mona Lisa",
    bunny: "rabbit",
    bike: "bicycle",
    kitten: "cat",
  },
  deny: ["dog house", "sea lion"],
};
const NO_ALIASES: AliasTable = { aliases: {}, deny: [] };

const resolve = (word: string, table = TABLE) => resolveCategory(word, CATEGORIES, table);

describe("resolveCategory (spec 04 §3)", () => {
  describe("rule 1: exact", () => {
    it("matches a category after normalizing, and returns the name as in the list", () => {
      expect(resolve("cat")).toEqual({ category: "cat", via: "exact" });
      expect(resolve("  The EIFFEL tower! ")).toEqual({
        category: "The Eiffel Tower",
        via: "exact",
      });
      expect(resolve("T-Shirt")).toEqual({ category: "t-shirt", via: "exact" });
    });

    it("beats partial: multi-word categories never fall through to one of their words", () => {
      expect(resolve("hot dog")).toEqual({ category: "hot dog", via: "exact" });
      expect(resolve("Police Car")).toEqual({ category: "police car", via: "exact" });
    });

    it("beats an alias for the same word", () => {
      const table = { aliases: { cat: "dog" }, deny: [] };
      expect(resolve("cat", table)).toEqual({ category: "cat", via: "exact" });
    });
  });

  describe("rule 2: alias", () => {
    it("maps a word through the alias table", () => {
      expect(resolve("Eiffel Tower")).toEqual({ category: "The Eiffel Tower", via: "alias" });
      expect(resolve("Mona Lisa")).toEqual({ category: "The Mona Lisa", via: "alias" });
      expect(resolve("bunny")).toEqual({ category: "rabbit", via: "alias" });
    });

    it("normalizes the word before looking it up", () => {
      expect(resolve(" BUNNY! ")).toEqual({ category: "rabbit", via: "alias" });
    });

    it("beats compact (fire truck would also match firetruck by rule 4)", () => {
      expect(resolve("fire truck")).toEqual({ category: "firetruck", via: "alias" });
    });

    it("ignores an alias whose target is not a category", () => {
      const table = { aliases: { kitty: "kitten" }, deny: [] };
      expect(resolve("kitty", table)).toBeNull();
    });
  });

  describe("rule 3: singular/plural", () => {
    it("strips a final s", () => {
      expect(resolve("cats")).toEqual({ category: "cat", via: "plural" });
      expect(resolve("horses")).toEqual({ category: "horse", via: "plural" });
      expect(resolve("police cars")).toEqual({ category: "police car", via: "plural" });
    });

    it("strips a final es", () => {
      expect(resolve("buses")).toEqual({ category: "bus", via: "plural" });
    });

    it("adds an s", () => {
      expect(resolve("pant")).toEqual({ category: "pants", via: "plural" });
    });

    it("also applies to alias keys", () => {
      expect(resolve("bikes")).toEqual({ category: "bicycle", via: "plural" });
      expect(resolve("Kittens")).toEqual({ category: "cat", via: "plural" });
      expect(resolve("bunnys")).toEqual({ category: "rabbit", via: "plural" });
    });

    it("prefers a category to an alias key for the same form", () => {
      const table = { aliases: { cat: "dog" }, deny: [] };
      expect(resolve("cats", table)).toEqual({ category: "cat", via: "plural" });
    });

    it("tries minus s before minus es (no real category pair makes this matter)", () => {
      expect(resolveCategory("axes", ["ax", "axe"], NO_ALIASES)).toEqual({
        category: "axe",
        via: "plural",
      });
    });
  });

  describe("rule 4: compact (no spaces or hyphens)", () => {
    it("matches across spaces and hyphens in either direction", () => {
      expect(resolve("fire truck", NO_ALIASES)).toEqual({ category: "firetruck", via: "compact" });
      expect(resolve("icecream")).toEqual({ category: "ice cream", via: "compact" });
      expect(resolve("teddy bear")).toEqual({ category: "teddy-bear", via: "compact" });
      expect(resolve("T Shirt")).toEqual({ category: "t-shirt", via: "compact" });
      expect(resolve("tshirt")).toEqual({ category: "t-shirt", via: "compact" });
    });
  });

  describe("rule 5: partial", () => {
    it("uses the phrase's last word when it is a category", () => {
      expect(resolve("green apple")).toEqual({ category: "apple", via: "partial" });
      expect(resolve("cat dog")).toEqual({ category: "dog", via: "partial" });
      expect(resolve("dog with cat")).toEqual({ category: "cat", via: "partial" });
    });

    it("never uses an earlier word, even when the last word is not a category", () => {
      expect(resolve("cat toy")).toBeNull();
      expect(resolve("apple pie")).toBeNull();
      expect(resolve("dog bone")).toBeNull();
    });

    it("only matches single words, so a multi-word category inside a longer phrase gives its last word", () => {
      expect(resolve("small police car")).toEqual({ category: "car", via: "partial" });
    });

    it("accepts phrases of up to 3 words", () => {
      expect(resolve("big fat cat")).toEqual({ category: "cat", via: "partial" });
      expect(resolve("a big fat cat")).toBeNull();
    });

    it("splits on spaces only, so a hyphenated word counts as one word", () => {
      expect(resolve("big teddy-bear")).toEqual({ category: "teddy-bear", via: "partial" });
      expect(resolve("man-spider")).toBeNull();
      expect(resolve("man spider")).toEqual({ category: "spider", via: "partial" });
    });
  });

  describe("deny list", () => {
    it("returns no match for a denied word that a rule would match", () => {
      expect(resolve("dog house", NO_ALIASES)).toEqual({ category: "house", via: "partial" });
      expect(resolve("dog house")).toBeNull();
      expect(resolve("  Dog  House! ")).toBeNull();
    });

    it("also blocks the plural of a denied word", () => {
      expect(resolve("sea lions")).toBeNull();
      expect(resolve("dog houses")).toBeNull();
      // Without that check, a plural could reach a category another way: here rule 5 ("lions").
      const plurals = ["lions"];
      expect(resolveCategory("sea lions", plurals, NO_ALIASES)).toEqual({
        category: "lions",
        via: "partial",
      });
      expect(resolveCategory("sea lions", plurals, { aliases: {}, deny: ["sea lion"] })).toBeNull();
    });

    it("beats every rule, including exact", () => {
      const deny = (word: string) => ({ aliases: TABLE.aliases, deny: [word] });
      expect(resolve("cat", deny("cat"))).toBeNull();
      expect(resolve("bunny", deny("bunny"))).toBeNull();
      expect(resolve("cats", deny("cats"))).toBeNull();
      expect(resolve("icecream", deny("icecream"))).toBeNull();
    });

    it("only blocks the whole word, not phrases that contain it", () => {
      expect(resolve("big dog house")).toEqual({ category: "house", via: "partial" });
    });
  });

  describe("rule 6: no match", () => {
    it("returns null for unknown words and for blank input", () => {
      expect(resolve("xylophone")).toBeNull();
      expect(resolve("quantum flux capacitor")).toBeNull();
      expect(resolve("")).toBeNull();
      expect(resolve(" ?! ")).toBeNull();
    });
  });
});
