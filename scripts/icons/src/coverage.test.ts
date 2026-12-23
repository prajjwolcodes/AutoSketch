import { describe, expect, it } from "vitest";
import { buildIconData, setInfo } from "./build";
import {
  analyzeWords,
  atLeastOne,
  disagreements,
  drawn,
  iconCase,
  iconDrawn,
  iconOptions,
  shippedAnswer,
  type Checks,
  type LoadedSet,
} from "./coverage";
import { emptyDenyList, type DenyList } from "./deny";
import type { IconFilter } from "./filter";
import { buildCleanIndex, type IconSet } from "./sets";
import { shippedFromBuild } from "./shipped";
import { parseWordList } from "./words";

const square = '<path fill="none" stroke="#000" d="M2 2h20v20H2z"/>';

function fakeSet(prefix: string, icons: Record<string, string>): LoadedSet {
  const set: IconSet = {
    info: {
      name: `Set ${prefix}`,
      version: "1.0.0",
      author: { name: "A" },
      license: { title: "MIT", spdx: "MIT", url: `https://example.com/${prefix}/LICENSE` },
    },
    metadata: {},
    json: {
      prefix,
      width: 24,
      height: 24,
      icons: Object.fromEntries(Object.entries(icons).map(([name, body]) => [name, { body }])),
    },
  };
  const config = { prefix, styles: [""] };
  return { config, set, index: buildCleanIndex(set, config) };
}

/** Icon aliases, and Quick, Draw! aliases. */
type TestAliases = { icons?: Record<string, string>; aliases?: Record<string, string> };

/**
 * The words as the API would resolve them if build-data had written these sets with these checks:
 * the data is built by build-data's own code, and matched by the API's resolveWord.
 */
function analyze(
  words: string[],
  categories: string[],
  sets: LoadedSet[],
  checks: Checks = {},
  { shipChecks = checks, ...aliases }: TestAliases & { shipChecks?: Checks } = {},
) {
  const built = buildIconData({
    sets,
    info: sets.map((s) => setInfo(s, { packageVersion: "1.0.0" })),
    filter: shipChecks.filter ?? (() => null),
    lettering: {},
    deny: shipChecks.deny ?? emptyDenyList(),
  });
  const shipped = shippedFromBuild(
    {
      index: { categories: categories.map((name) => ({ name })) },
      aliases: { aliases: {}, icons: {}, deny: [], ...aliases },
    },
    built,
  );
  return analyzeWords(words, sets, shipped, checks);
}

describe("atLeastOne", () => {
  it("is 1 − C(n−d, k) / C(n, k)", () => {
    expect(atLeastOne(10, 3, 3)).toBeCloseTo(1 - 35 / 120, 12);
    expect(atLeastOne(10, 0, 3)).toBe(0);
    expect(atLeastOne(10, 8, 3)).toBe(1); // only 2 undrawable words: 3 can't all be undrawable
    expect(atLeastOne(3689, 381, 1)).toBeCloseTo(381 / 3689, 12);
  });
});

describe("analyzeWords", () => {
  const fake = fakeSet("fake", {
    robot: square,
    cat: '<path d="M2 2h20v20H2z"/>',
    broken: "<defs/>",
  });

  it("resolves as the API does, and records every icon option, drawable or not", () => {
    const [cat, robots, broken, none] = analyze(
      ["cat", "robots", "broken", "xyzzy"],
      ["cat"],
      [fake],
    );
    expect(cat!.quickdraw).toEqual({ category: "cat", via: "exact" });
    expect(cat!.match).toEqual({ source: "quickdraw", category: "cat", via: "exact" });
    expect(cat!.served).toBeNull();
    expect(cat!.options).toMatchObject([
      { set: "fake", icon: "cat", drawable: true, paint: "fill" },
    ]);
    expect(robots!.quickdraw).toBeNull();
    expect(robots!.served).toEqual({ set: "fake", icon: "robot", key: "robot", via: "plural" });
    expect(robots!.options).toMatchObject([
      { name: "robot", icon: "robot", via: "plural", drawable: true, paint: "stroke" },
    ]);
    expect(broken!.options).toMatchObject([{ drawable: false, reason: "unsupported" }]);
    expect(broken!.served).toBeNull();
    expect(none).toEqual({
      word: "xyzzy",
      quickdraw: null,
      match: null,
      served: null,
      options: [],
      wordDenied: false,
    });
  });

  const first = fakeSet("first", { robot: square });
  const second = fakeSet("second", { robot: square, robots: square });
  const noFirstRobot: IconFilter = (prefix, icon) =>
    prefix === "first" && icon === "robot" ? { kind: "category", categories: ["System"] } : null;

  it("falls through the next set, then the word's plural, as the API does (T8.12)", () => {
    const checks: Checks = {
      filter: noFirstRobot,
      deny: { version: 1, words: [], icons: ["second:robot"] },
    };
    const [robot] = analyze(["robot"], [], [first, second], checks);
    expect(robot!.options.map((o) => `${o.set}:${o.icon}`)).toEqual([
      "first:robot",
      "second:robot",
      "second:robots",
    ]);
    expect(robot!.options[0]).toMatchObject({ excluded: { kind: "category" }, denied: false });
    expect(robot!.options[1]).toMatchObject({ denied: true });
    expect(robot!.served).toEqual({ set: "second", icon: "robots", key: "robots", via: "plural" });
    const [filtered] = analyze(["robot"], [], [first, second], { filter: noFirstRobot });
    expect(filtered!.served).toMatchObject({ set: "second", icon: "robot" });
  });

  it("keeps a rejected word and its plural undrawn when a new set has icons of both names", () => {
    const rejected: DenyList = { version: 1, words: ["ring"], icons: [] };
    const words = ["ring", "Rings", "bell"];
    const old = fakeSet("old", { robot: square });
    const added = fakeSet("added", { ring: square, rings: square, bell: square });
    const ship = (sets: LoadedSet[], deny?: DenyList) => {
      const results = analyze(words, [], sets, { deny });
      expect(disagreements(results)).toEqual([]);
      return results.map(shippedAnswer);
    };
    expect(ship([old])).toEqual([null, null, null]);
    expect(ship([old], rejected)).toEqual([null, null, null]);
    // The new set would draw all three, and with the reject draws only the third.
    expect(ship([old, added])).toEqual(["added:ring", "added:rings", "added:bell"]);
    expect(ship([old, added], rejected)).toEqual([null, null, "added:bell"]);
    const [ring, rings, bell] = analyze(words, [], [added], { deny: rejected });
    expect([ring!, rings!, bell!].map((r) => r.wordDenied)).toEqual([true, true, false]);
  });

  it("keeps a rejected word's icon for the words that borrow it through an alias", () => {
    const deny: DenyList = { version: 1, words: ["robot"], icons: [] };
    const icons = { android: "robot" };
    const results = analyze(["robot", "android"], [], [second], { deny }, { icons });
    expect(results.map(shippedAnswer)).toEqual([null, "second:robot"]);
    expect(disagreements(results)).toEqual([]);
  });

  it("counts a word as icon-drawn only when no Quick, Draw! rule 1–4 matches it", () => {
    const [cat, robot, catRobot] = analyze(["cat", "robot", "cat robot"], ["cat", "robot"], [fake]);
    expect(iconDrawn(cat!)).toBe(false); // exact category, and its icon isn't used
    expect(iconDrawn(robot!)).toBe(false);
    expect(catRobot!.quickdraw?.via).toBe("partial");
    expect(iconDrawn(catRobot!)).toBe(false); // no "cat-robot" icon: rule 5 draws it
    expect(drawn(catRobot!)).toBe(true);
  });

  it("finds the words whose shipped icon the inputs no longer give: build-data is due", () => {
    const deny = { version: 1 as const, words: [], icons: ["first:robot"] };
    // Shipped before the reject, analyzed with it.
    const results = analyze(["robot", "cat"], [], [first, second], { deny }, { shipChecks: {} });
    expect(disagreements(results)).toEqual([
      { word: "robot", ships: "first:robot", expected: "second:robot" },
    ]);
    const current = analyze(["robot", "cat"], [], [first, second], { deny });
    expect(disagreements(current)).toEqual([]);
  });
});

describe("aliases (v1.2)", () => {
  const first = fakeSet("first", { robot: square, android: square });
  const second = fakeSet("second", { robot: square });
  const deny = (words: string[], icons: string[] = []): DenyList => ({ version: 1, words, icons });

  it("an icon alias's icons come after the word's own, and draw it once those are rejected", () => {
    const aliases = { icons: { android: "robot", "wall-e": "robot" } };
    const words = ["android", "Wall-e"];
    const [android, wallE] = analyze(words, [], [first, second], {}, aliases);
    const options = ["first:android exact", "first:robot alias", "second:robot alias"];
    expect(android!.options.map((o) => `${o.set}:${o.icon} ${o.via}`)).toEqual(options);
    expect(android!.served).toMatchObject({ icon: "android", via: "exact" });
    expect(wallE!.options.map((o) => o.via)).toEqual(["alias", "alias"]);
    expect(wallE!.served).toEqual({ set: "first", icon: "robot", key: "robot", via: "alias" });
    expect(shippedAnswer(wallE!)).toBe("first:robot");

    const rejected = deny([], ["first:android", "first:robot"]);
    const after = analyze(words, [], [first, second], { deny: rejected }, aliases);
    expect(after.map(shippedAnswer)).toEqual(["second:robot", "second:robot"]);
    expect(disagreements(after)).toEqual([]);
  });

  it("a Quick, Draw! alias leaves the word no icon case; rejected, the word gets nothing", () => {
    const aliases = {
      aliases: { android: "cat", "robot cat": "dog" },
      icons: { "wall-e": "robot" },
    };
    const words = ["android", "robot cat", "wall-e", "cat"];
    const before = analyze(words, ["cat", "dog"], [first], {}, aliases);
    expect(before.map(shippedAnswer)).toEqual([
      "quickdraw:cat", // though "first" has an icon of the name
      "quickdraw:dog",
      "first:robot",
      "quickdraw:cat",
    ]);
    expect(before.map(iconCase)).toEqual([false, false, true, false]);
    expect(disagreements(before)).toEqual([]);

    const rejected = deny(["android", "robot cat", "wall-e", "cat"]);
    const after = analyze(words, ["cat", "dog"], [first], { deny: rejected }, aliases);
    // Not even rule 5 for "robot cat", or the category of its own name for "cat".
    expect(after.map(shippedAnswer)).toEqual([null, null, null, null]);
    // What they had is still known, so the review page can show it.
    expect(after.map((r) => r.quickdraw)).toEqual(before.map((r) => r.quickdraw));
    expect(after.map(iconCase)).toEqual(before.map(iconCase));
    expect(disagreements(after)).toEqual([]);
    // The data as it was before the rejects: build-data is due for all four.
    const old = analyze(
      words,
      ["cat", "dog"],
      [first],
      { deny: rejected },
      { ...aliases, shipChecks: {} },
    );
    expect(disagreements(old)).toEqual([
      { word: "android", ships: "quickdraw:cat", expected: null },
      { word: "robot cat", ships: "quickdraw:dog", expected: null },
      { word: "wall-e", ships: "first:robot", expected: null },
      { word: "cat", ships: "quickdraw:cat", expected: null },
    ]);
  });
});

describe("iconOptions", () => {
  const set = fakeSet("fake", {
    camera: square,
    "camera-off": square,
    "car-crash": square,
    "fire-truck": square,
    bean: square,
    box: square,
    trees: square,
  });
  const firstOption = (word: string) => iconOptions(word, [set])[0];

  it("matches the whole name only: exact, then minus s, minus es, plus s", () => {
    expect(firstOption("camera")).toMatchObject({ name: "camera", via: "exact" });
    expect(firstOption("Fire Truck")).toMatchObject({ name: "fire-truck", via: "exact" });
    expect(firstOption("beans")).toMatchObject({ name: "bean", via: "plural" });
    expect(firstOption("boxes")).toMatchObject({ name: "box", via: "plural" }); // minus "es"
    expect(firstOption("tree")).toMatchObject({ name: "trees", via: "plural" }); // plus "s"
    expect(firstOption("car")).toBeUndefined(); // never "car-crash"
    expect(firstOption("camera off")).toMatchObject({ name: "camera-off" });
    expect(firstOption("")).toBeUndefined();
  });

  it("lists an icon once when two forms name it (an Iconify alias)", () => {
    const icon: IconSet = {
      ...set.set,
      json: {
        ...set.set.json,
        icons: { robot: { body: square } },
        aliases: { robots: { parent: "robot" } },
      },
    };
    const config = { prefix: "fake", styles: [""] };
    const aliased: LoadedSet = { config, set: icon, index: buildCleanIndex(icon, config) };
    expect(iconOptions("robot", [aliased])).toMatchObject([
      { name: "robot", icon: "robot", viaAlias: false },
    ]);
    // At the form the filter lets it through for, which can be the later one (data/allow.json).
    const onlyPlural: IconFilter = (_prefix, _icon, name) =>
      name === "robots" ? null : { kind: "category", categories: ["System"] };
    const [option, ...others] = iconOptions("robot", [aliased], { filter: onlyPlural });
    expect(option).toMatchObject({ name: "robots", icon: "robot", via: "plural" });
    expect(option!.excluded).toBeUndefined();
    expect(others).toEqual([]);
  });
});

describe("parseWordList", () => {
  it("trims lines and drops blank ones, CRLF or LF", () => {
    expect(parseWordList("cat\r\n  dog \n\nfire truck\n")).toEqual(["cat", "dog", "fire truck"]);
  });
});
