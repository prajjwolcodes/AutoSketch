// What a word is drawn with, by the API's own resolver, and whether that is another word's picture.
import { describe, expect, it } from "vitest";
import { loadLibrary } from "./library";

const library = loadLibrary();

describe("borrows", () => {
  it.each([
    ["starfish", "an alias of a doodle: a star"],
    ["crab cake", "the last word of a phrase: a cake"],
    ["whirlpool", "an alias of an icon: a vortex"],
    ["starfishes", "the plural of an alias"],
  ])("%s: %s", (word) => {
    expect(library.isLibraryWord(word)).toBe(true);
    expect(library.borrows(word)).toBe(true);
  });

  it.each([
    ["star", "a doodle"],
    ["stars", "its plural"],
    ["hotdog", "a doodle's name, written as one word"],
    ["igloo", "an icon"],
    ["xylograph", "nothing"],
    // On scripts/icons/review/deny.json.
    ["sunshine", "a rejected word"],
  ])("not %s: %s", (word) => {
    expect(library.borrows(word)).toBe(false);
  });
});
