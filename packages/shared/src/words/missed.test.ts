import { describe, expect, it } from "vitest";
import { addMissedWord, MISSED_WORDS_LIMIT, parseMissedWords, type MissedWord } from "./missed";

const miss = (word: string, count = 1, lastAt = 1, turn = false): MissedWord => ({
  word,
  count,
  lastAt,
  turn,
});

describe("addMissedWord (spec 07 §7)", () => {
  it("puts a new word first, trimmed, with count 1", () => {
    expect(addMissedWord([miss("puppet")], "  Wales ", false, 5)).toEqual([
      miss("Wales", 1, 5),
      miss("puppet"),
    ]);
  });

  it("a repeat, by normalized word, moves to the front with count + 1 and the newest spelling", () => {
    const list = [miss("cat"), miss("Cafe", 2, 1), miss("dog")];
    expect(addMissedWord(list, "café!", false, 9)).toEqual([
      miss("café!", 3, 9),
      miss("cat"),
      miss("dog"),
    ]);
  });

  it("sets turn once a word came up on your turn, and keeps it", () => {
    const once = addMissedWord([], "puppet", true, 1);
    expect(once).toEqual([miss("puppet", 1, 1, true)]);
    expect(addMissedWord(once, "puppet", false, 2)).toEqual([miss("puppet", 2, 2, true)]);
    expect(addMissedWord([miss("run")], "run", true, 3)).toEqual([miss("run", 2, 3, true)]);
  });

  it(`keeps at most ${MISSED_WORDS_LIMIT}, dropping the oldest`, () => {
    let list: MissedWord[] = [];
    for (let i = 0; i <= MISSED_WORDS_LIMIT; i++) list = addMissedWord(list, `w${i}`, false, i);
    expect(list).toHaveLength(MISSED_WORDS_LIMIT);
    expect(list[0]?.word).toBe(`w${MISSED_WORDS_LIMIT}`);
    expect(list.at(-1)?.word).toBe("w1");
  });

  it("records nothing for a word with no letters or digits, and leaves the list as it was", () => {
    const list = [miss("cat")];
    const next = addMissedWord(list, "?!", true, 2);
    expect(next).toEqual(list);
    expect(next).not.toBe(list);
  });
});

describe("parseMissedWords", () => {
  it("reads version 1, in the stored order", () => {
    const words = [miss("puppet", 2, 10, true), miss("Wales")];
    expect(parseMissedWords({ version: 1, words })).toEqual(words);
  });

  it.each([undefined, null, "x", [], { words: [] }, { version: 2, words: [miss("a")] }])(
    "reads %j as empty",
    (value) => {
      expect(parseMissedWords(value)).toEqual([]);
    },
  );

  it("leaves out invalid entries and later repeats", () => {
    const words = [
      miss("cat"),
      { word: "dog", count: 0, lastAt: 1, turn: false },
      { word: "dog", count: 1.5, lastAt: 1, turn: false },
      { word: "cow", count: 1, lastAt: "now", turn: false },
      { word: "pig", count: 1, lastAt: 1, turn: "yes" },
      { word: 7, count: 1, lastAt: 1, turn: false },
      miss("?!"),
      miss("CAT"),
      "puppet",
      null,
      miss("run"),
    ];
    expect(parseMissedWords({ version: 1, words })).toEqual([miss("cat"), miss("run")]);
  });

  it(`keeps at most ${MISSED_WORDS_LIMIT}`, () => {
    const words = Array.from({ length: MISSED_WORDS_LIMIT + 5 }, (_, i) => miss(`w${i}`));
    expect(parseMissedWords({ version: 1, words })).toHaveLength(MISSED_WORDS_LIMIT);
  });
});
