import { describe, expect, it } from "vitest";
import { normalizeWord } from "./normalize";
import { splitCombination } from "./combination";
import {
  COMBINATION_JOINER,
  iconAliasTargets,
  iconKey,
  iconKeyForms,
  rejectForms,
  resolveCategory,
  resolveWord,
  wordDataFrom,
  type AliasTable,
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

describe("resolveCategory's lookup", () => {
  it("is made once for a list and an alias table, not for every word", () => {
    let made = 0;
    const table: AliasTable = {
      aliases: TABLE.aliases,
      get deny() {
        made += 1;
        return TABLE.deny;
      },
    };
    const words = ["cat", "bunny", "dog house", "T Shirt", "green apple", "nothing"];
    expect(words.map((word) => resolve(word, table)?.category)).toEqual([
      ...["cat", "rabbit", undefined, "t-shirt"],
      ...["apple", undefined],
    ]);
    expect(made).toBe(1);
  });

  it("is made anew for another list with the same table, and the other way round", () => {
    expect(resolveCategory("bike", ["bicycle"], TABLE)?.category).toBe("bicycle");
    expect(resolveCategory("bike", ["car"], TABLE)).toBeNull();
    expect(resolveCategory("bike", CATEGORIES, NO_ALIASES)).toBeNull();
    expect(resolveCategory("bike", CATEGORIES, TABLE)?.category).toBe("bicycle");
  });

  it("of two entries with the same normalized form, the first counts", () => {
    const table: AliasTable = { aliases: { "Kitty!": "cat", kitty: "dog" }, deny: ["Hot  Dog!"] };
    expect(resolve("kitty", table)).toEqual({ category: "cat", via: "alias" });
    expect(resolve("hot dog", table)).toBeNull();
    expect(resolveCategory("cat", ["Cat", "cat"], NO_ALIASES)?.category).toBe("Cat");
    expect(resolveCategory("ice-cream!", ["icecream", "ice cream"], NO_ALIASES)).toEqual({
      category: "icecream",
      via: "compact",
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

describe("iconAliasTargets (spec 08 §2, v1.2)", () => {
  const targets = (word: string, aliases: Record<string, string>) =>
    iconAliasTargets(word, new Map(Object.entries(aliases)));

  it("gives the target of the word's own alias, then its singulars', then its plural's", () => {
    const aliases = { boxes: "crate", boxe: "chest", box: "parcel", boxess: "case" };
    expect(targets("Boxes!", aliases)).toEqual(["crate", "chest", "parcel", "case"]);
    expect(targets("box", aliases)).toEqual(["parcel"]);
    expect(targets("boxe", aliases)).toEqual(["chest", "crate"]);
  });

  it("gives none for a word without one", () => {
    expect(targets("box", {})).toEqual([]);
    expect(targets("boxer", { box: "parcel" })).toEqual([]);
    expect(targets("", { s: "parcel" })).toEqual(["parcel"]); // "" plus "s": resolveWord never asks
  });
});

describe("rejectForms (spec 04 §3, step 2)", () => {
  it("is the word itself, normalized, and what it can be the regular plural of", () => {
    expect(rejectForms(" Ring!")).toEqual(["ring"]);
    expect(rejectForms("Rings")).toEqual(["rings", "ring"]);
    expect(rejectForms("boxes")).toContain("box");
    expect(rejectForms("puppies")).toContain("puppy");
    expect(rejectForms("wolves")).toContain("wolf");
    expect(rejectForms("knives")).toContain("knife");
    // "-ves" gives "-fe" after an i only: "caves" isn't the plural of "café".
    expect(rejectForms("caves")).toEqual(["caves", "cave", "cav", "caf"]);
  });

  it("has each of them with spaces and with hyphens", () => {
    expect(rejectForms("Machu-Picchu")).toEqual(["machu-picchu", "machu picchu"]);
    expect(rejectForms("Machu Picchu")).toEqual(["machu picchu", "machu-picchu"]);
    expect(rejectForms("gold rings")).toEqual([
      ...["gold rings", "gold-rings"],
      ...["gold ring", "gold-ring"],
    ]);
  });

  it("has only the word itself for one that just looks like a plural", () => {
    for (const word of ["news", "Shorts", "clothes"]) {
      expect(rejectForms(word)).toEqual([word.toLowerCase()]);
    }
  });

  it("doesn't go from a word to its plural, nor from a phrase to its last word", () => {
    expect(rejectForms("bean")).toEqual(["bean"]);
    expect(rejectForms("gold ring")).not.toContain("ring");
  });
});

describe("resolveWord (spec 08 §2)", () => {
  /** The alias file's `icons`; tests of other steps never reach one. */
  const ICON_ALIASES = { padlock: "lock", "stair lift": "elevator", bunny: "box" };
  const data = (keys: string[], deniedWords: string[] = []): WordData => ({
    categories: CATEGORIES,
    aliases: TABLE,
    icons: { keys: new Set(keys) },
    iconAliases: new Map(Object.entries(ICON_ALIASES)),
    deniedWords: new Set(deniedWords),
    joiner: "+",
  });
  const KEYS = ["lock", "boot", "box", "bells", "fire-extinguisher", "race-car", "dog-house"];
  const resolve = (word: string, keys = KEYS, denied: string[] = []) =>
    resolveWord(word, data(keys, denied));
  /** An icon match; `keys` defaults to the key alone. */
  const icon = (key: string, ...others: string[]) => ({
    source: "icons",
    key,
    keys: [key, ...others],
    via: "icon",
  });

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

  it("3. the alias deny list stops Quick, Draw! only: icons are still tried", () => {
    // "dog house" is denied (rule 5 would give "house"); its icon key still matches.
    expect(resolve("dog house")).toEqual(icon("dog-house"));
    expect(resolve("dog house", ["lock"])).toBeNull();
    // A denied word's plural is denied too ("sea lions" for "sea lion"), and gets no rule 5.
    expect(resolve("sea lions", ["sea-lion"])).toEqual(icon("sea-lion"));
  });

  it("4. Quick, Draw! rules 1–4 come before icons", () => {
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

  it("5. icons: the whole key, or its singular or plural", () => {
    expect(resolve("lock")).toEqual(icon("lock"));
    expect(resolve("Locks")).toEqual(icon("lock"));
    expect(resolve("boots")).toEqual(icon("boot"));
    expect(resolve("boxes")).toEqual(icon("box"));
    expect(resolve("bell")).toEqual(icon("bells"));
    expect(resolve("Fire Extinguisher")).toEqual(icon("fire-extinguisher"));
    // Only whole keys: "bell" doesn't reach bell-off, "fire" doesn't reach fire-extinguisher.
    expect(resolve("bell", ["bell-off"])).toBeNull();
    expect(resolve("fire")).toBeNull();
  });

  it("keys: all the word's forms that are served, the one its first drawing comes from first", () => {
    expect(resolve("bell", ["bell", "bells", "bells-ring"])).toEqual(icon("bell", "bells"));
    expect(resolve("bells", ["bell", "bells"])).toEqual(icon("bells", "bell"));
  });

  it("6. icon aliases: for a word no icon is named after, or its singular or plural", () => {
    const lock = { source: "icons", key: "lock", keys: ["lock"], via: "icon-alias" };
    expect(resolve("padlock")).toEqual(lock);
    expect(resolve(" PadLocks!")).toEqual(lock);
    // One key only: the target's plural could be something else.
    expect(resolve("padlock", ["lock", "locks"])).toEqual(lock);
    // The word's own icon comes first, and so do Quick, Draw!'s rules 1–4 ("bunny" → rabbit).
    expect(resolve("padlock", ["lock", "padlock"])).toEqual(icon("padlock"));
    expect(resolve("bunny")).toMatchObject({ category: "rabbit", via: "alias" });
    // A target that isn't served is ignored.
    expect(resolve("stair lift")).toBeNull();
    expect(resolve("padlock", ["box"])).toBeNull();
  });

  it("an icon alias's plural form: minus s, minus es, plus s, as rule 3", () => {
    const resolveWith = (word: string, aliases: Record<string, string>) =>
      resolveWord(word, {
        ...data(["lock", "box"]),
        iconAliases: new Map(Object.entries(aliases)),
      });
    expect(resolveWith("safes", { safe: "lock", saf: "box" })).toMatchObject({ key: "lock" });
    expect(resolveWith("crutches", { crutch: "box" })).toMatchObject({ key: "box" });
    expect(resolveWith("scissor", { scissors: "box" })).toMatchObject({ key: "box" });
    // The first form whose target is served, not the first form with an alias.
    expect(resolveWith("safes", { safe: "vault", saf: "box" })).toMatchObject({ key: "box" });
  });

  it("7. rule 5 (partial) comes after icons and icon aliases", () => {
    expect(resolve("race car")).toEqual(icon("race-car"));
    const partial = { source: "quickdraw", category: "car", via: "partial" };
    expect(resolve("race car", ["lock"])).toEqual(partial);
    const aliased = { ...data(["lock"]), iconAliases: new Map([["race car", "lock"]]) };
    expect(resolveWord("race car", aliased)).toMatchObject({ key: "lock", via: "icon-alias" });
  });

  it("8. no match: null", () => {
    expect(resolve("xyzzy")).toBeNull();
    expect(resolve("   ")).toBeNull();
  });

  describe("2. a rejected word and its plural match nothing, whatever could draw them", () => {
    /**
     * Every way to draw a word: [how, the word, its plural, the served keys, what draws it]. The
     * plural is null where nothing would draw it anyway.
     */
    const ways: [string, string, string | null, string[], object][] = [
      ["Quick, Draw! rule 1 (exact)", "cat", "cats", [], { category: "cat", via: "exact" }],
      ["rule 2 (alias)", "Bunny", "bunnys", [], { category: "rabbit", via: "alias" }],
      ["rule 3 (plural)", "pant", "pants", [], { category: "pants", via: "plural" }],
      ["rule 4 (compact)", "teddy bear", null, [], { via: "compact" }],
      ["rule 5 (partial)", "race car", null, [], { category: "car", via: "partial" }],
      ["an icon of its name", "lock", "locks", ["lock"], { key: "lock", via: "icon" }],
      ["an icon of its plural's name", "ring", "Rings", ["rings"], { key: "rings", via: "icon" }],
      ["an icon alias", "padlock", "padlocks", ["lock"], { key: "lock", via: "icon-alias" }],
    ];

    it.each(ways)("%s", (_how, word, plural, keys, match) => {
      expect(resolve(word, keys)).toMatchObject(match);
      const rejected = [normalizeWord(word)];
      expect(resolve(word, keys, rejected)).toBeNull();
      expect(resolve(` ${word.toUpperCase()}! `, keys, rejected)).toBeNull();
      // Another word's reject changes nothing.
      expect(resolve(word, keys, ["xyzzy"])).toMatchObject(match);
      if (plural === null) return;
      expect(resolve(plural, keys)).not.toBeNull();
      expect(resolve(plural, keys, rejected)).toBeNull();
    });

    it("stays so when a new icon set brings an icon of its name, its plural's, or both", () => {
      expect(resolve("ring", [])).toBeNull();
      for (const added of [["ring"], ["rings"], ["ring", "rings"]]) {
        expect(resolve("ring", added)).not.toBeNull();
        expect(resolve("rings", added)).not.toBeNull();
        expect(resolve("ring", added, ["ring"])).toBeNull();
        expect(resolve("rings", added, ["ring"])).toBeNull();
      }
    });

    it("blocks plurals in -ies and -ves, which no other rule here knows", () => {
      const keys = ["puppies", "wolves", "knives"];
      for (const [word, plural] of [
        ["puppy", "puppies"],
        ["wolf", "wolves"],
        ["knife", "knives"],
      ] as const) {
        expect(resolve(plural, keys)).toEqual(icon(plural));
        expect(resolve(plural, keys, [word])).toBeNull();
      }
    });

    it("holds for the word spelled with a hyphen or a space instead", () => {
      const keys = ["machu-picchu"];
      for (const word of ["Machu Picchu", "Machu-Picchu"]) {
        expect(resolve(word, keys)).toEqual(icon("machu-picchu"));
        expect(resolve(word, keys, ["machu picchu"])).toBeNull();
        expect(resolve(word, keys, ["machu-picchu"])).toBeNull();
      }
    });

    it("holds for each part of a Combination word, which the extension asks for on its own", () => {
      const parts = splitCombination("lock+Ring", COMBINATION_JOINER);
      if (parts === null || parts === "malformed") throw new Error("not a Combination word");
      const keys = ["lock", "ring"];
      expect(resolve(parts.second, keys)).toEqual(icon("ring"));
      expect(resolve(parts.second, keys, ["ring"])).toBeNull();
      expect(resolve(parts.first, keys, ["ring"])).toEqual(icon("lock"));
    });

    it("leaves other words alone: a look-alike, a rejected plural's singular, a longer phrase", () => {
      const keys = ["news", "bean", "beans", "gold-ring", "lock"];
      expect(resolve("news", keys, ["new"])).toEqual(icon("news"));
      expect(resolve("bean", keys, ["beans"])).toEqual(icon("bean", "beans"));
      expect(resolve("gold ring", keys, ["ring"])).toEqual(icon("gold-ring"));
      // And a word that borrows a rejected word's icon: only the word was rejected.
      expect(resolve("padlock", keys, ["lock"])).toMatchObject({ key: "lock", via: "icon-alias" });
    });
  });
});

describe("wordDataFrom (T8.12)", () => {
  const files = {
    index: { categories: CATEGORIES.map((name) => ({ name, slug: name.replace(/ /g, "-") })) },
    aliases: { ...TABLE, icons: { padlock: "lock" } },
    icons: { keys: ["lock", "tools"], deniedWords: ["ring"] },
  };

  it("looks icon aliases up by normalized word, however the file writes them", () => {
    const written = { ...files, aliases: { ...TABLE, icons: { "Pad  Lock": "lock" } } };
    expect([...wordDataFrom(written).iconAliases]).toEqual([["pad lock", "lock"]]);
    expect(resolveWord("pad lock", wordDataFrom(written))).toMatchObject({ key: "lock" });
  });

  it("builds resolveWord's data from the API's files, with the Combination joiner", () => {
    const data = wordDataFrom(files);
    expect(data.categories).toEqual(CATEGORIES);
    expect(data.aliases).toEqual(TABLE);
    expect([...data.icons.keys]).toEqual(["lock", "tools"]);
    expect([...data.deniedWords]).toEqual(["ring"]);
    expect([...data.iconAliases]).toEqual([["padlock", "lock"]]);
    expect(data.joiner).toBe(COMBINATION_JOINER);
    expect(COMBINATION_JOINER).toBe("+");
  });

  it("resolves through it: an icon under the plural when the word's own key isn't served", () => {
    const data = wordDataFrom(files);
    expect(resolveWord("tool", data)).toMatchObject({ source: "icons", key: "tools", via: "icon" });
    expect(resolveWord("padlock", data)).toMatchObject({ key: "lock", via: "icon-alias" });
    expect(resolveWord("lock+tool", data)).toBeNull();
  });
});
