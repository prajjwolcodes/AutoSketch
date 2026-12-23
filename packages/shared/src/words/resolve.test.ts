import { describe, expect, it } from "vitest";
import {
  COMBINATION_JOINER,
  findIconKey,
  iconKey,
  iconKeyForms,
  resolveCategory,
  resolveWord,
  wordDataFrom,
  type AliasTable,
  type IconKeys,
  type WordData,
} from "./resolve";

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

describe("iconKey and iconKeyForms (spec 08 §2)", () => {
  it("normalizes the word and joins its words with hyphens", () => {
    expect(iconKey("Fire  Extinguisher")).toBe("fire-extinguisher");
    expect(iconKey("  T-Shirt ")).toBe("t-shirt");
    expect(iconKey("")).toBe("");
  });

  it("tries the key, minus s, minus es, plus s, in that order", () => {
    expect(iconKeyForms("boxes")).toEqual([
      { key: "boxes", via: "exact" },
      { key: "boxe", via: "plural" },
      { key: "box", via: "plural" },
      { key: "boxess", via: "plural" },
    ]);
    expect(iconKeyForms("bell")).toEqual([
      { key: "bell", via: "exact" },
      { key: "bells", via: "plural" },
    ]);
    expect(iconKeyForms("s").map((f) => f.key)).toEqual(["s", "ss"]);
    expect(iconKeyForms("es").map((f) => f.key)).toEqual(["es", "e", "ess"]);
    expect(iconKeyForms(" ")).toEqual([]);
  });
});

describe("resolveWord (spec 08 §2)", () => {
  const icons = (keys: string[], deniedWords: string[] = []): IconKeys => ({
    keys: new Set(keys),
    deniedWords: new Set(deniedWords),
  });
  const data = (keys: string[], deniedWords: string[] = []): WordData => ({
    categories: CATEGORIES,
    aliases: TABLE,
    icons: icons(keys, deniedWords),
    joiner: "+",
  });
  const KEYS = ["lock", "boot", "box", "bells", "fire-extinguisher", "race-car", "dog-house"];
  const resolve = (word: string, keys = KEYS, denied: string[] = []) =>
    resolveWord(word, data(keys, denied));

  it("1. a word with the Combination joiner matches nothing, though both parts would", () => {
    expect(resolve("cat+lock")).toBeNull();
    expect(resolve("C++")).toBeNull();
    // Without the rule, normalizing drops the "+" and rule 5 takes the last word, as v1 did with
    // "eye+baseball bat" (spec 07 §6).
    expect(resolveCategory("lock+race car", CATEGORIES, TABLE)).toEqual({
      category: "car",
      via: "partial",
    });
    expect(resolve("lock+race car")).toBeNull();
    expect(() => resolveWord("cat", { ...data(KEYS), joiner: "" })).toThrow(RangeError);
  });

  it("2. the alias deny list stops Quick, Draw! only: icons are still tried", () => {
    // "dog house" is denied (rule 5 would give "house"); its icon key still matches.
    expect(resolve("dog house")).toEqual({ source: "icons", key: "dog-house", via: "icon" });
    expect(resolve("dog house", ["lock"])).toBeNull();
    // A denied word's plural is denied too ("sea lions" for "sea lion"), and gets no rule 5.
    expect(resolve("sea lions", ["sea-lion"])).toEqual({
      source: "icons",
      key: "sea-lion",
      via: "icon",
    });
  });

  it("3. Quick, Draw! rules 1–4 come before icons", () => {
    const all = [...KEYS, "cat", "kitten", "cats", "teddy-bear", "rabbits"];
    expect(resolve("cat", all)).toEqual({ source: "quickdraw", category: "cat", via: "exact" });
    expect(resolve("kitten", all)).toEqual({ source: "quickdraw", category: "cat", via: "alias" });
    expect(resolve("cats", all)).toEqual({ source: "quickdraw", category: "cat", via: "plural" });
    expect(resolve("teddy bear", all)).toEqual({
      source: "quickdraw",
      category: "teddy-bear",
      via: "compact",
    });
    expect(resolve("bunnies", all)).toBeNull(); // no rule: "bunnie" isn't an alias, nor a key
  });

  it("4. icons: the whole key, or its singular or plural", () => {
    expect(resolve("lock")).toEqual({ source: "icons", key: "lock", via: "icon" });
    expect(resolve("Locks")).toEqual({ source: "icons", key: "lock", via: "icon" });
    expect(resolve("boots")).toEqual({ source: "icons", key: "boot", via: "icon" });
    expect(resolve("boxes")).toEqual({ source: "icons", key: "box", via: "icon" });
    expect(resolve("bell")).toEqual({ source: "icons", key: "bells", via: "icon" });
    expect(resolve("Fire Extinguisher")).toEqual({
      source: "icons",
      key: "fire-extinguisher",
      via: "icon",
    });
    // Only whole keys: "bell" doesn't reach bell-off, "fire" doesn't reach fire-extinguisher.
    expect(resolve("bell", ["bell-off"])).toBeNull();
    expect(resolve("fire")).toBeNull();
  });

  it("5. rule 5 (partial) comes after icons", () => {
    expect(resolve("race car")).toEqual({ source: "icons", key: "race-car", via: "icon" });
    expect(resolve("race car", ["lock"])).toEqual({
      source: "quickdraw",
      category: "car",
      via: "partial",
    });
  });

  it("deniedWords: the word gets no icon, whatever key it reaches; other forms still do", () => {
    const keys = ["rings", "race-car"];
    expect(findIconKey("ring", icons(keys))).toBe("rings"); // by plus "s"
    expect(resolve("ring", keys, ["ring"])).toBeNull();
    expect(resolve("Ring ", keys, ["ring"])).toBeNull(); // compared normalized
    expect(resolve("rings", keys, ["ring"])).toEqual({
      source: "icons",
      key: "rings",
      via: "icon",
    });
    // A denied word still gets rule 5.
    expect(resolve("race car", keys, ["race car"])).toEqual({
      source: "quickdraw",
      category: "car",
      via: "partial",
    });
  });

  it("6. no match: null", () => {
    expect(resolve("xyzzy")).toBeNull();
    expect(resolve("   ")).toBeNull();
  });
});

describe("wordDataFrom (T8.12)", () => {
  const files = {
    index: { categories: CATEGORIES.map((name) => ({ name, slug: name.replace(/ /g, "-") })) },
    aliases: TABLE,
    icons: { keys: ["lock", "tools"], deniedWords: ["ring"] },
  };

  it("builds resolveWord's data from the API's files, with the Combination joiner", () => {
    const data = wordDataFrom(files);
    expect(data.categories).toEqual(CATEGORIES);
    expect(data.aliases).toBe(TABLE);
    expect([...data.icons.keys]).toEqual(["lock", "tools"]);
    expect([...data.icons.deniedWords]).toEqual(["ring"]);
    expect(data.joiner).toBe(COMBINATION_JOINER);
    expect(COMBINATION_JOINER).toBe("+");
  });

  it("resolves through it: an icon under the plural when the word's own key isn't served", () => {
    const data = wordDataFrom(files);
    expect(resolveWord("tool", data)).toEqual({ source: "icons", key: "tools", via: "icon" });
    expect(resolveWord("lock+tool", data)).toBeNull();
  });
});
