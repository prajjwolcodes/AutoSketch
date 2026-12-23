import { describe, expect, it } from "vitest";
import { splitCombination } from "./combination";

describe("splitCombination", () => {
  it("is null for a word without the joiner", () => {
    expect(splitCombination("cat", "+")).toBeNull();
    expect(splitCombination("baseball bat", "+")).toBeNull();
    expect(splitCombination("", "+")).toBeNull();
  });

  it("splits the game's form into two parts, keeping spaces inside a part", () => {
    expect(splitCombination("eye+baseball bat", "+")).toEqual({
      first: "eye",
      second: "baseball bat",
    });
    expect(splitCombination("cloud+London Eye", "+")).toEqual({
      first: "cloud",
      second: "London Eye",
    });
  });

  it("trims each part", () => {
    expect(splitCombination("  eye +  baseball bat ", "+")).toEqual({
      first: "eye",
      second: "baseball bat",
    });
  });

  it.each(["C++", "a+b+c", "+b", "a+", "+", " + ", "a+ +b", "a++b"])(
    "is malformed for %j: not exactly two non-empty parts",
    (word) => {
      expect(splitCombination(word, "+")).toBe("malformed");
    },
  );

  it("uses the joiner it is given", () => {
    expect(splitCombination("eye+bat", "&")).toBeNull();
    expect(splitCombination("eye&bat", "&")).toEqual({ first: "eye", second: "bat" });
  });
});
