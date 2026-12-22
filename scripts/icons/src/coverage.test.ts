import { describe, expect, it } from "vitest";
import { analyzeWords, atLeastOne, type LoadedSet } from "./coverage";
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
    expect(none).toEqual({ word: "xyzzy", quickdraw: null, icons: {} });
  });
});

describe("parseWordList", () => {
  it("trims lines and drops blank ones, CRLF or LF", () => {
    expect(parseWordList("cat\r\n  dog \n\nfire truck\n")).toEqual(["cat", "dog", "fire truck"]);
  });
});
