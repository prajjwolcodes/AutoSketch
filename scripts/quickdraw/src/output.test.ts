import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { readCategories } from "./categories";
import { ATTRIBUTION, categoryData, dataIndex, slugify, writeJsonAtomic } from "./output";

describe("slugify", () => {
  it("lowercases and turns spaces into hyphens (spec 04 §2 step 6)", () => {
    expect(slugify("The Eiffel Tower")).toBe("the-eiffel-tower");
    expect(slugify("teddy-bear")).toBe("teddy-bear");
    expect(slugify("cat")).toBe("cat");
  });

  it("gives every category in categories.txt a unique, file-safe slug", async () => {
    const slugs = (await readCategories()).map(slugify);
    expect(new Set(slugs).size).toBe(345);
    expect(slugs.filter((slug) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))).toEqual([]);
  });
});

describe("categoryData", () => {
  it("keeps the category name, the attribution, and each drawing's id and strokes", () => {
    const strokes: [number[], number[]][] = [
      [
        [1, 2],
        [3, 4],
      ],
    ];
    expect(
      categoryData("The Eiffel Tower", [
        { id: "123", drawing: strokes, size: { strokes: 1, points: 2 } },
      ]),
    ).toEqual({
      category: "The Eiffel Tower",
      attribution: "Quick, Draw! by Google Creative Lab, CC BY 4.0",
      drawings: [{ id: "123", strokes }],
    });
    expect(ATTRIBUTION).toBe("Quick, Draw! by Google Creative Lab, CC BY 4.0");
  });
});

describe("dataIndex", () => {
  it("lists names and slugs in the given order, with the format version and build time", () => {
    expect(dataIndex(["cat", "The Eiffel Tower"], new Date("2026-12-18T10:00:00Z"))).toEqual({
      version: 1,
      generatedAt: "2026-12-18T10:00:00.000Z",
      categories: [
        { name: "cat", slug: "cat" },
        { name: "The Eiffel Tower", slug: "the-eiffel-tower" },
      ],
    });
  });
});

describe("writeJsonAtomic", () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  });

  it("writes compact JSON with a final newline, replacing the old file, and leaves no temp file", async () => {
    dir = await mkdtemp(join(tmpdir(), "autosketch-output-"));
    const file = pathToFileURL(join(dir, "cat.json"));
    await writeJsonAtomic(file, { old: true });
    const bytes = await writeJsonAtomic(file, { a: [1, 2], b: "é" });
    const text = await readFile(file, "utf8");
    expect(text).toBe('{"a":[1,2],"b":"é"}\n');
    expect(bytes).toBe(Buffer.byteLength(text));
    expect(await readdir(dir)).toEqual(["cat.json"]);
  });
});
