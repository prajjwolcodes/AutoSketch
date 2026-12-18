import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readCategories } from "./categories";
import {
  ATTRIBUTION,
  categoryData,
  computeDataHash,
  dataIndex,
  slugify,
  writeIndex,
  writeJsonAtomic,
} from "./output";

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
  it("lists names and slugs in the given order, with the format version, hash and time", () => {
    const index = dataIndex(
      ["cat", "The Eiffel Tower"],
      "0123456789abcdef",
      new Date("2026-12-18T10:00:00Z"),
    );
    expect(index).toEqual({
      version: 1,
      dataHash: "0123456789abcdef",
      generatedAt: "2026-12-18T10:00:00.000Z",
      categories: [
        { name: "cat", slug: "cat" },
        { name: "The Eiffel Tower", slug: "the-eiffel-tower" },
      ],
    });
  });
});

describe("computeDataHash and writeIndex", () => {
  let dir: string;
  let outDir: URL;
  const T1 = new Date("2026-12-18T10:00:00Z");
  const T2 = new Date("2026-12-19T10:00:00Z");

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "autosketch-index-"));
    outDir = pathToFileURL(`${dir}/`);
    await writeFile(join(dir, "cat.json"), '{"category":"cat"}\n');
    await writeFile(join(dir, "the-eiffel-tower.json"), '{"category":"The Eiffel Tower"}\n');
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const readIndexFile = async () => JSON.parse(await readFile(join(dir, "index.json"), "utf8"));

  it("hashes the category files' bytes concatenated in index order (SHA-256, 16 hex chars)", async () => {
    const expected = createHash("sha256")
      .update('{"category":"cat"}\n{"category":"The Eiffel Tower"}\n')
      .digest("hex")
      .slice(0, 16);
    expect(await computeDataHash(outDir, ["cat", "The Eiffel Tower"])).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{16}$/);
    // Order matters.
    expect(await computeDataHash(outDir, ["The Eiffel Tower", "cat"])).not.toBe(expected);
  });

  it("writes index.json when there is none", async () => {
    const { index, rewritten } = await writeIndex(outDir, ["cat", "The Eiffel Tower"], T1);
    expect(rewritten).toBe(true);
    expect(await readIndexFile()).toEqual(index);
    expect(index.dataHash).toBe(await computeDataHash(outDir, ["cat", "The Eiffel Tower"]));
  });

  it("leaves index.json untouched when version and dataHash are unchanged", async () => {
    await writeIndex(outDir, ["cat", "The Eiffel Tower"], T1);
    const before = await stat(join(dir, "index.json"));
    const again = await writeIndex(outDir, ["cat", "The Eiffel Tower"], T2);
    expect(again.rewritten).toBe(false);
    expect(again.index.generatedAt).toBe(T1.toISOString());
    expect(await readIndexFile()).toMatchObject({ generatedAt: T1.toISOString() });
    expect((await stat(join(dir, "index.json"))).mtimeMs).toBe(before.mtimeMs);
  });

  it("rewrites index.json when a category file changes", async () => {
    const first = await writeIndex(outDir, ["cat", "The Eiffel Tower"], T1);
    await writeFile(join(dir, "cat.json"), '{"category":"cat","changed":true}\n');
    const second = await writeIndex(outDir, ["cat", "The Eiffel Tower"], T2);
    expect(second.rewritten).toBe(true);
    expect(second.index.dataHash).not.toBe(first.index.dataHash);
    expect(await readIndexFile()).toMatchObject({ generatedAt: T2.toISOString() });
  });

  it("rewrites index.json when the set of categories changes", async () => {
    await writeIndex(outDir, ["cat", "The Eiffel Tower"], T1);
    const second = await writeIndex(outDir, ["cat"], T2);
    expect(second.rewritten).toBe(true);
    expect((await readIndexFile()).categories).toEqual([{ name: "cat", slug: "cat" }]);
  });

  it("rewrites index.json when its version is not the current one, or it is unreadable", async () => {
    const { index } = await writeIndex(outDir, ["cat"], T1);
    await writeFile(join(dir, "index.json"), JSON.stringify({ ...index, version: 0 }));
    expect((await writeIndex(outDir, ["cat"], T2)).rewritten).toBe(true);
    expect(await readIndexFile()).toMatchObject({ version: 1, generatedAt: T2.toISOString() });

    await writeFile(join(dir, "index.json"), "{ not json");
    expect((await writeIndex(outDir, ["cat"], T1)).rewritten).toBe(true);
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
