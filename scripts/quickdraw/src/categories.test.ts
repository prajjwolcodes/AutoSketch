import { describe, expect, it } from "vitest";
import { parseOnly, readCategories } from "./categories";

describe("readCategories", () => {
  it("reads the 345 names from categories.txt", async () => {
    const names = await readCategories();
    expect(names).toHaveLength(345);
    expect(names).toContain("The Eiffel Tower");
  });
});

describe("parseOnly", () => {
  const known = ["cat", "The Eiffel Tower", "bicycle"];

  it("splits on commas and trims", () => {
    expect(parseOnly("cat, The Eiffel Tower ,bicycle", known)).toEqual([
      "cat",
      "The Eiffel Tower",
      "bicycle",
    ]);
  });

  it("is null when --only wasn't given, and rejects an empty value", () => {
    expect(parseOnly(undefined, known)).toBeNull();
    expect(() => parseOnly("", known)).toThrow("--only");
    expect(() => parseOnly(" , ", known)).toThrow("--only");
  });

  it("rejects names that aren't categories (names are case-sensitive)", () => {
    expect(() => parseOnly("cat,the eiffel tower", known)).toThrow(
      "Not in categories.txt: the eiffel tower",
    );
  });
});
