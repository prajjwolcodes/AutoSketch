import { describe, expect, it } from "vitest";
import { emptyDenyList } from "./deny";
import { renderReviewPage, type ReviewPage, type ReviewWord } from "./preview";
import {
  choosePage,
  pageTally,
  pickSample,
  sampledWord,
  SAMPLE_LOGIC,
  samplePage,
  sampleTally,
} from "./sample";

const word = (key: string, more: Partial<ReviewWord> = {}): ReviewWord => ({
  word: key,
  key,
  blockedBy: [key],
  beats: null,
  ships: `first:${key.replace(/ /g, "-")}`,
  alias: null,
  change: "new",
  candidates: [],
  distances: [],
  samples: [],
  excluded: [],
  ...more,
});
const sources = { quickdraw: "Quick, Draw!", first: "First Icons", second: "Second Icons" };
const page = (words: ReviewWord[]): ReviewPage => ({
  generatedAt: new Date(0),
  release: "v1.1",
  words,
  dropped: [word("dropped")],
  deny: emptyDenyList(),
  coverage: { listSize: 100, drawableElsewhere: 3 },
  sample: null,
  sources,
  notes: [],
  categoryTable: [],
});
const letters = [..."abcdefghijklmnopqrstuvwxyz"];
const self = (item: string) => item;

describe("pickSample", () => {
  it("picks that many different items, the same ones for the same seed", () => {
    const picked = pickSample(letters, 10, 1, self);
    expect(new Set(picked).size).toBe(10);
    expect(letters).toEqual(expect.arrayContaining(picked));
    expect(pickSample(letters, 10, 1, self)).toEqual(picked);
    expect(pickSample([...letters].reverse(), 10, 1, self)).toEqual(picked);
    expect(pickSample(letters, 10, 2, self)).not.toEqual(picked);
    expect(pickSample(letters, 100, 1, self)).toHaveLength(26);
  });

  it("keeps the others when an item goes away, and takes the next one in line", () => {
    const [gone, ...others] = pickSample(letters, 10, 1, self);
    const after = pickSample(
      letters.filter((letter) => letter !== gone),
      10,
      1,
      self,
    );
    expect(after.slice(0, 9)).toEqual(others);
    expect(after).toEqual(pickSample(letters, 11, 1, self).slice(1));
  });

  it("gives every item the same chance", () => {
    const times = new Map(letters.map((letter) => [letter, 0]));
    const seeds = 2600;
    for (let seed = 0; seed < seeds; seed++) {
      for (const letter of pickSample(letters, 5, seed, self)) {
        times.set(letter, times.get(letter)! + 1);
      }
    }
    // 500 each, give or take: the standard deviation is about 20.
    for (const [letter, n] of times) expect(Math.abs(n - 500), letter).toBeLessThan(100);
  });
});

describe("samplePage and choosePage", () => {
  const words = [
    ...letters.map((letter) => word(letter)),
    word("known", { change: null }),
    word("other picture", { change: "first" }),
    word("rejected", { change: null, ships: null }),
  ];

  it("shows a sample of the new words only, in the page's order", () => {
    const sample = samplePage(page(words), 10, 1);
    const shown = sample.words.map((w) => w.key);
    expect(shown).toEqual([...pickSample(letters, 10, 1, self)].sort());
    expect(sample).toMatchObject({ sample: { of: 26, seed: 1 }, coverage: null, dropped: [] });
    expect(samplePage(page(words), 1000, 1).words).toHaveLength(26);
  });

  it("chooses by the commands' options: a sample, words by name, or everything", () => {
    const whole = page(words);
    expect(choosePage(whole, { seed: "1" })).toBe(whole);
    expect(choosePage(whole, { sample: "10", seed: "2" })).toEqual(samplePage(whole, 10, 2));
    const named = choosePage(whole, { seed: "1", words: " Known,other  picture" });
    expect(named.words.map((w) => w.key)).toEqual(["known", "other picture"]);
    expect(named).toMatchObject({ sample: null, coverage: null, dropped: [] });
  });

  it("refuses options that would quietly show something else", () => {
    const whole = page(words);
    expect(() => choosePage(whole, { seed: "1", words: "known,cat" })).toThrow(/page: cat/);
    expect(() => choosePage(whole, { seed: "1", words: "a", sample: "3" })).toThrow(/together/);
    expect(() => choosePage(whole, { seed: "1", sample: "many" })).toThrow(/--sample .*"many"/);
    expect(() => choosePage(whole, { seed: "x", sample: "3" })).toThrow(/--seed .*"x"/);
  });
});

describe("the count of rejects", () => {
  const rejects = (words: string[], icons: string[]) => ({
    words: new Set(words),
    icons: new Set(icons),
  });
  const rings = { ships: "first:rings", blockedBy: ["rings", "ring"] };

  it("counts a picture rejected with its icon, its word, or the word it is the plural of", () => {
    const rejected = (words: string[], icons: string[]) =>
      sampledWord(rings, rejects(words, icons), sources).rejected;
    expect(rejected([], [])).toBe(false);
    expect(rejected([], ["first:rings"])).toBe(true);
    expect(rejected(["rings"], [])).toBe(true);
    expect(rejected(["ring"], [])).toBe(true);
    // Another word, or a further picture of this one.
    expect(rejected(["bell"], ["second:rings", "first:ring"])).toBe(false);
  });

  it("says where the picture comes from, by name", () => {
    const source = (ships: string) =>
      sampledWord({ ships, blockedBy: [] }, rejects([], []), sources).source;
    expect(source("second:bell")).toBe("Second Icons");
    expect(source("quickdraw:The Mona Lisa")).toBe("Quick, Draw!");
    expect(source("third:bell")).toBe("third");
  });

  const tallied = [
    ...Array.from({ length: 5 }, () => ({ source: "First Icons", rejected: false })),
    ...Array.from({ length: 2 }, () => ({ source: "Quick, Draw!", rejected: false })),
    { source: "Second Icons", rejected: true },
    { source: "Second Icons", rejected: true },
    { source: "First Icons", rejected: true },
    { source: "Second Icons", rejected: false },
  ];
  const text =
    "3 of 11 rejected (27.3%). Second Icons 2 of 3, First Icons 1 of 6, Quick, Draw! 0 of 2.";

  it("counts them in all and by source, the one with the most rejects first", () => {
    expect(sampleTally(tallied)).toBe(text);
    expect(sampleTally([])).toContain("0 of 0 rejected (0.0%)");
  });

  it("starts from the page's own deny list", () => {
    const words = [word("bell"), word("rings", rings), word("cat", { ships: "quickdraw:cat" })];
    const of = (list: string[], icons: string[]) =>
      pageTally({ ...page(words), deny: { version: 1, words: list, icons } });
    expect(of([], [])).toMatch(/^0 of 3 rejected/);
    expect(of(["ring"], ["first:bell"])).toBe(
      "2 of 3 rejected (66.7%). First Icons 2 of 2, Quick, Draw! 0 of 1.",
    );
  });

  it("gives the same in the page, from the text it embeds (SAMPLE_LOGIC)", () => {
    const inPage = new Function(
      `"use strict"; const __name = (fn) => fn; ${SAMPLE_LOGIC}; return { sampledWord, sampleTally };`,
    )() as { sampledWord: typeof sampledWord; sampleTally: typeof sampleTally };
    expect(inPage.sampleTally).not.toBe(sampleTally);
    expect(inPage.sampleTally(tallied)).toBe(text);
    expect(inPage.sampledWord(rings, rejects(["ring"], []), sources)).toEqual({
      source: "First Icons",
      rejected: true,
    });
    const html = renderReviewPage(samplePage(page([word("bell")]), 1, 1));
    expect(html).toContain(SAMPLE_LOGIC);
  });
});

describe("the sample's page", () => {
  const whole = page([word("bell"), word("cat"), word("known", { change: null })]);

  it("says what it is, and leaves out what only the whole page has", () => {
    const html = renderReviewPage(samplePage(whole, 1, 7));
    expect(html).toContain(
      "A sample: 1 of the 2 words that are new since v1.1, picked at random (seed 7).",
    );
    expect(html).toContain('<option value="all" selected>all words (1)</option>');
    expect(html).not.toContain('<option value="new"');
    expect(html).not.toContain("Dropped by the automatic filter");
    expect(html).toContain('"coverage":null,"sample":{"of":2,"seed":7}');
  });

  it("is not a sample without the option", () => {
    const html = renderReviewPage(whole);
    expect(html).not.toContain("A sample:");
    expect(html).toContain('<option value="new" selected>new since v1.1 (2)</option>');
    expect(html).toContain("Dropped by the automatic filter: 1 words");
    expect(html).toContain('"sample":null');
  });
});
