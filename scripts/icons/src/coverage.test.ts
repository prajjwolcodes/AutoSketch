import { describe, expect, it } from "vitest";
import { buildIconData, setInfo } from "./build";
import {
  analyzeWords,
  atLeastOne,
  disagreements,
  drawn,
  fallThrough,
  iconDrawn,
  iconOptions,
  type Checks,
  type LoadedSet,
} from "./coverage";
import { emptyDenyList } from "./deny";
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

/**
 * The words as the API would resolve them if build-data had written these sets with these checks:
 * the data is built by build-data's own code, and matched by the API's resolveWord.
 */
function analyze(
  words: string[],
  categories: string[],
  sets: LoadedSet[],
  checks: Checks = {},
  shipChecks: Checks = checks,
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
      aliases: { aliases: {}, deny: [] },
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

  it("gives a denied word no icon, and no other word its key", () => {
    const deny = { version: 1 as const, words: ["robot"], icons: [] };
    const [word, plural] = analyze(["Robot", "robots"], [], [first], { deny });
    expect(word).toMatchObject({ wordDenied: true, served: null, match: null });
    expect(plural).toMatchObject({ wordDenied: false, served: null });
    expect(disagreements([word!, plural!], deny)).toEqual([]);
  });

  it("never falls through to a key the deny list's words take out", () => {
    // "robots" is rejected as an icon; "robot" is a denied word, so its key is served to nobody.
    const deny = { version: 1 as const, words: ["robot"], icons: ["second:robots"] };
    const [robots] = analyze(["robots"], [], [second], { deny });
    expect(robots!.served).toBeNull();
    expect(fallThrough(robots!, deny).map((o) => o.name)).toEqual(["robots"]);
    expect(disagreements([robots!], deny)).toEqual([]);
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
    const results = analyze(["robot", "cat"], [], [first, second], { deny }, {});
    expect(disagreements(results, deny)).toEqual([
      { word: "robot", ships: "first:robot", expected: "second:robot" },
    ]);
    const current = analyze(["robot", "cat"], [], [first, second], { deny });
    expect(disagreements(current, deny)).toEqual([]);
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
  });
});

describe("parseWordList", () => {
  it("trims lines and drops blank ones, CRLF or LF", () => {
    expect(parseWordList("cat\r\n  dog \n\nfire truck\n")).toEqual(["cat", "dog", "fire truck"]);
  });
});
