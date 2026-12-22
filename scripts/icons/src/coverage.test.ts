import { describe, expect, it } from "vitest";
import { analyzeWords, atLeastOne, iconDrawn, type LoadedSet } from "./coverage";
import type { IconFilter } from "./filter";
import { buildCleanIndex, type IconSet } from "./sets";
import { parseWordList } from "./words";

describe("atLeastOne", () => {
  it("is 1 − C(n−d, k) / C(n, k)", () => {
    expect(atLeastOne(10, 3, 3)).toBeCloseTo(1 - 35 / 120, 12);
    expect(atLeastOne(10, 0, 3)).toBe(0);
    expect(atLeastOne(10, 8, 3)).toBe(1); // only 2 undrawable words: 3 can't all be undrawable
    expect(atLeastOne(3689, 381, 1)).toBeCloseTo(381 / 3689, 12);
  });
});

describe("analyzeWords", () => {
  const set: IconSet = {
    info: { name: "Fake", author: { name: "A" }, license: { title: "MIT", spdx: "MIT" } },
    metadata: {},
    json: {
      prefix: "fake",
      width: 24,
      height: 24,
      icons: {
        robot: { body: '<path fill="none" stroke="#000" d="M2 2h20v20H2z"/>' },
        cat: { body: '<path d="M2 2h20v20H2z"/>' },
        broken: { body: "<defs/>" },
      },
    },
  };
  const loaded: LoadedSet = {
    config: { prefix: "fake", styles: [""] },
    set,
    index: buildCleanIndex(set, { prefix: "fake", styles: [""] }),
  };

  it("resolves Quick, Draw! first and records each set's icon, drawable or not", () => {
    const [cat, robots, broken, none] = analyzeWords(
      ["cat", "robots", "broken", "xyzzy"],
      ["cat"],
      { aliases: {}, deny: [] },
      [loaded],
    );
    expect(cat!.quickdraw).toEqual({ category: "cat", via: "exact" });
    expect(cat!.icons.fake).toMatchObject({ icon: "cat", drawable: true, paint: "fill" });
    expect(robots!.quickdraw).toBeNull();
    expect(robots!.icons.fake).toMatchObject({
      icon: "robot",
      via: "plural",
      drawable: true,
      paint: "stroke",
    });
    expect(broken!.icons.fake).toMatchObject({ drawable: false, reason: "unsupported" });
    expect(none).toEqual({
      word: "xyzzy",
      quickdraw: null,
      icons: {},
      wordDenied: false,
      chosen: null,
    });
    expect(robots!.chosen).toBe("fake");
    expect(broken!.chosen).toBeNull();
  });

  const second: LoadedSet = {
    config: { prefix: "other", styles: [""] },
    set: { ...set, json: { ...set.json, prefix: "other" } },
    index: buildCleanIndex(
      { ...set, json: { ...set.json, prefix: "other" } },
      { prefix: "other", styles: [""] },
    ),
  };
  const noRobots: IconFilter = (prefix, icon) =>
    prefix === "fake" && icon === "robot" ? { kind: "category", categories: ["System"] } : null;

  it("falls back to the next set when the filter drops an icon or the deny list rejects it", () => {
    const [filtered] = analyzeWords(["robot"], [], { aliases: {}, deny: [] }, [loaded, second], {
      filter: noRobots,
    });
    expect(filtered!.icons.fake).toMatchObject({ excluded: { kind: "category" }, denied: false });
    expect(filtered!.chosen).toBe("other");
    const [denied] = analyzeWords(["robot"], [], { aliases: {}, deny: [] }, [loaded, second], {
      deny: { version: 1, words: [], icons: ["fake:robot", "other:robot"] },
    });
    expect(denied!.icons.fake!.denied).toBe(true);
    expect(denied!.chosen).toBeNull();
  });

  it("gives a denied word no icon at all, matched by its normalized form", () => {
    const [word] = analyzeWords(["Robot"], [], { aliases: {}, deny: [] }, [loaded, second], {
      deny: { version: 1, words: ["robot"], icons: [] },
    });
    expect(word).toMatchObject({ wordDenied: true, chosen: null });
  });

  it("counts a word as icon-drawn unless Quick, Draw! rules 1–4 match it", () => {
    const [cat, robot, catRobot] = analyzeWords(
      ["cat", "robot", "cat robot"],
      ["cat", "robot"],
      { aliases: {}, deny: [] },
      [loaded],
    );
    expect(iconDrawn(cat!)).toBe(false); // exact category, and its icon isn't used
    expect(iconDrawn(robot!)).toBe(false);
    expect(catRobot!.quickdraw?.via).toBe("partial");
    expect(iconDrawn(catRobot!)).toBe(false); // no "cat-robot" icon: rule 5 draws it
  });
});

describe("parseWordList", () => {
  it("trims lines and drops blank ones, CRLF or LF", () => {
    expect(parseWordList("cat\r\n  dog \n\nfire truck\n")).toEqual(["cat", "dog", "fire truck"]);
  });
});
