// The committed apps/api/public/data/ must be consistent: index.json lists every category in
// categories.txt order, at the current format version, with the dataHash of the files on disk.
// If this fails after a pipeline change, rerun `pnpm --filter quickdraw build-data`.
import { readFile } from "node:fs/promises";
import type { CategoryData, DataIndex } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { readCategories } from "./categories";
import { computeDataHash, DATA_DIR, DATA_VERSION, slugify } from "./output";
import { doodleKey, readRejects } from "./rejects";

describe("committed data (apps/api/public/data)", () => {
  it("has an index.json matching categories.txt and the category files", async () => {
    const index = JSON.parse(await readFile(new URL("index.json", DATA_DIR), "utf8")) as DataIndex;
    const categories = await readCategories();
    expect(index.version).toBe(DATA_VERSION);
    expect(index.categories).toEqual(categories.map((name) => ({ name, slug: slugify(name) })));
    expect(index.dataHash).toBe(await computeDataHash(DATA_DIR, categories));
  });

  it("has 30 doodles in each category, less those that the user rejected", async () => {
    const rejects = await readRejects();
    const categories = await readCategories();
    const keys = await Promise.all(
      categories.map(async (category) => {
        const file = new URL(`${slugify(category)}.json`, DATA_DIR);
        const { drawings } = JSON.parse(await readFile(file, "utf8")) as CategoryData;
        return drawings.map(({ id }) => doodleKey(category, id));
      }),
    );
    expect(keys.flat().filter((key) => rejects.has(key))).toEqual([]);
    expect(keys.flat()).toHaveLength(categories.length * 30 - rejects.size);
  });
});
