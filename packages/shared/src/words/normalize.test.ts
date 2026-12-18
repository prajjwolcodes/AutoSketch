import { describe, expect, it } from "vitest";
import { normalizeWord } from "./normalize";

describe("normalizeWord (spec 04 §3)", () => {
  it("lowercases and trims", () => {
    expect(normalizeWord("  The Eiffel Tower ")).toBe("the eiffel tower");
  });

  it("collapses runs of whitespace (spaces, tabs, newlines) to one space", () => {
    expect(normalizeWord("hot \t\n  dog")).toBe("hot dog");
  });

  it("strips punctuation but keeps spaces and hyphens", () => {
    expect(normalizeWord("Jack-o'-Lantern!")).toBe("jack-o-lantern");
    expect(normalizeWord("Mr. Bean")).toBe("mr bean");
    expect(normalizeWord("t-shirt")).toBe("t-shirt");
    expect(normalizeWord("rock & roll")).toBe("rock roll"); // the space left behind collapses
    expect(normalizeWord("(cat)?")).toBe("cat");
  });

  it("removes diacritics", () => {
    expect(normalizeWord("Crème Brûlée")).toBe("creme brulee");
    expect(normalizeWord("jalapeño")).toBe("jalapeno");
    expect(normalizeWord("Ångström")).toBe("angstrom");
  });

  it("folds compatibility forms such as full-width letters", () => {
    expect(normalizeWord("ｃａｔ")).toBe("cat");
  });

  it("keeps digits and letters of other scripts", () => {
    expect(normalizeWord("7 Up")).toBe("7 up");
    expect(normalizeWord("Кот")).toBe("кот");
  });

  it("returns an empty string for blank or punctuation-only input", () => {
    expect(normalizeWord("   ")).toBe("");
    expect(normalizeWord("?!.")).toBe("");
  });
});
