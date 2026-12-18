// The committed apps/api/public/data/ must be consistent: index.json lists every category in
// categories.txt order, at the current format version, with the dataHash of the files on disk.
// If this fails after a pipeline change, rerun `pnpm --filter quickdraw build-data`.
import { readFile } from "node:fs/promises";
import type { DataIndex } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { readCategories } from "./categories";
import { computeDataHash, DATA_DIR, DATA_VERSION, slugify } from "./output";

describe("committed data (apps/api/public/data)", () => {
  it("has an index.json matching categories.txt and the category files", async () => {
    const index = JSON.parse(await readFile(new URL("index.json", DATA_DIR), "utf8")) as DataIndex;
    const categories = await readCategories();
    expect(index.version).toBe(DATA_VERSION);
    expect(index.categories).toEqual(categories.map((name) => ({ name, slug: slugify(name) })));
    expect(index.dataHash).toBe(await computeDataHash(DATA_DIR, categories));
  });
});
