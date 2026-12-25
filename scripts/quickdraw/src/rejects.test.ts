// The list of the doodles that the user took out: its form, and what is left without them.
import { readFile } from "node:fs/promises";
import { formatList, parseList, readList } from "@autosketch/icons/review-list";
import { describe, expect, it } from "vitest";
import { readCategories } from "./categories";
import { doodleKey, readRejects, REJECTS, REJECTS_FILE, withoutRejects } from "./rejects";

const list = (...doodles: unknown[]) => parseList(REJECTS, { version: 1, doodles });

describe("the list", () => {
  it("names a doodle by its category and its id", () => {
    expect(doodleKey("castle", "6516894460805120")).toBe("castle/6516894460805120");
    const doodles = ["The Eiffel Tower/5", "castle/12", "t-shirt/7"];
    expect(list(...[...doodles].reverse()).doodles).toEqual(doodles);
  });

  it.each([
    ["a category alone", "castle"],
    ["no id", "castle/"],
    ["no category", "/12"],
    ["an id that is no number", "castle/x"],
    ["two ids", "castle/1/2"],
    ["a space before the id", "castle /12"],
    ["a line more", "castle/12\n"],
    ["something else than text", 12],
  ])("refuses %s", (_, entry) => {
    expect(() => list(entry)).toThrow(/^rejected doodles: /);
  });

  it("the committed one is in its written form, and every category on it exists", async () => {
    expect(await readFile(REJECTS_FILE, "utf8")).toBe(
      formatList(REJECTS, await readList(REJECTS, REJECTS_FILE)),
    );
    const rejects = [...(await readRejects())];
    // The three that the user had taken out before there was a review page.
    expect(rejects).toEqual(
      expect.arrayContaining([
        "baseball bat/4612481722875904",
        "baseball bat/6481733761368064",
        "castle/6516894460805120",
      ]),
    );
    const categories = await readCategories();
    for (const key of rejects) expect(categories, key).toContain(key.split("/")[0]);
  });

  it("is empty before there is a file", async () => {
    expect(await readRejects(new URL("./none.json", REJECTS_FILE))).toEqual(new Set());
  });
});

describe("withoutRejects", () => {
  const doodles = [{ id: "1" }, { id: "2" }, { id: "3" }];

  it("leaves out the category's rejected doodles, and keeps the others in their order", () => {
    const rejects = new Set(["castle/2", "bat/1"]);
    expect(withoutRejects("castle", doodles, rejects)).toEqual([{ id: "1" }, { id: "3" }]);
    expect(withoutRejects("cat", doodles, rejects)).toEqual(doodles);
  });

  it("refuses to leave a category empty", () => {
    const all = new Set(["castle/1", "castle/2", "castle/3"]);
    expect(() => withoutRejects("castle", doodles, all)).toThrow("every doodle is rejected");
    expect(withoutRejects("castle", [], all)).toEqual([]);
  });
});
