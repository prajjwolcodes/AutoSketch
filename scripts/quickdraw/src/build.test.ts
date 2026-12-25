import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { CategoryData, Stroke } from "@autosketch/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildData, dataFileSizes, reportLines, type BuildOptions } from "./build";
import { categoryData, computeDataHash } from "./output";
import type { CategoryResult } from "./pipeline";

const ALL = ["cat", "The Eiffel Tower", "bicycle"];

/** A pipeline result choosing `count` one-stroke drawings, after reading `bytesRead` bytes. */
function fakeResult(category: string, count = 30, bytesRead = 1000): CategoryResult {
  const chosen = Array.from({ length: count }, (_, i) => ({
    id: `${category}-${i}`,
    drawing: [
      [
        [0, 9],
        [0, 9],
      ],
    ] as Stroke[],
    size: { strokes: 1, points: 2 },
    score: 1,
  }));
  return {
    category,
    scan: {
      candidates: chosen,
      bytesRead,
      totalBytes: 100_000,
      linesScanned: count + 10,
      invalidLines: 0,
      unrecognizedLines: 10,
      rejectedLines: 0,
      stoppedEarly: true,
    },
    stats: { strokes: { median: 1, iqr: 1 }, points: { median: 2, iqr: 1 } },
    selection: {
      chosen,
      eligible: count,
      method: "proportional",
      groups: [{ strokes: 1, eligible: count, slots: count }],
    },
    ms: 1,
  };
}

let dir: string;
let outDir: URL;
let waits: number[];
let runs: string[];
let logs: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "autosketch-build-"));
  outDir = pathToFileURL(`${dir}/`);
  waits = [];
  runs = [];
  logs = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** buildData on the temp dir, with a recording run (default: always succeeds) and an instant sleep. */
const build = (options: Partial<BuildOptions> = {}) =>
  buildData({
    categories: ALL,
    allCategories: ALL,
    outDir,
    concurrency: 2,
    force: false,
    sleep: async (ms) => {
      waits.push(ms);
    },
    now: () => new Date("2026-12-18T10:00:00Z"),
    log: (line) => logs.push(line),
    ...options,
    run: async (category) => {
      runs.push(category);
      return (options.run ?? (async (c: string) => fakeResult(c)))(category);
    },
  });

const readJson = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(join(dir, name), "utf8"));

describe("buildData", () => {
  it("writes each category's file and an index of the categories with a file", async () => {
    const { outcomes, indexed } = await build();
    expect(outcomes.map((o) => o.status)).toEqual(["written", "written", "written"]);
    expect((await readdir(dir)).sort()).toEqual([
      "bicycle.json",
      "cat.json",
      "index.json",
      "the-eiffel-tower.json",
    ]);
    expect(await readJson("the-eiffel-tower.json")).toEqual(
      categoryData("The Eiffel Tower", fakeResult("The Eiffel Tower").selection.chosen),
    );
    expect(indexed).toEqual(ALL);
    expect(await readJson("index.json")).toEqual({
      version: 1,
      dataHash: await computeDataHash(outDir, ALL),
      generatedAt: "2026-12-18T10:00:00.000Z",
      categories: [
        { name: "cat", slug: "cat" },
        { name: "The Eiffel Tower", slug: "the-eiffel-tower" },
        { name: "bicycle", slug: "bicycle" },
      ],
    });
  });

  it("skips a category whose file exists, unless forced, and still indexes it", async () => {
    await writeFile(join(dir, "cat.json"), '"from an earlier run"\n');
    const { outcomes, indexed } = await build();
    expect(outcomes[0]).toEqual({ category: "cat", status: "skipped", rejected: 0 });
    expect(runs.sort()).toEqual(["The Eiffel Tower", "bicycle"]);
    expect(await readJson("cat.json")).toBe("from an earlier run");
    expect(indexed).toEqual(ALL);

    runs = [];
    const forced = await build({ force: true });
    expect(forced.outcomes.map((o) => o.status)).toEqual(["written", "written", "written"]);
    expect(runs.sort()).toEqual(["The Eiffel Tower", "bicycle", "cat"]);
    expect(await readJson("cat.json")).toMatchObject({ category: "cat" });
  });

  it("indexes categories built in earlier runs when only some are built now", async () => {
    await build({ categories: ["bicycle"] });
    const { indexed } = await build({ categories: ["cat"] });
    expect(indexed).toEqual(["cat", "bicycle"]); // categories.txt order
  });

  it("retries a failed download 3 times with backoff, then marks it failed and goes on", async () => {
    const { outcomes, indexed } = await build({
      run: async (category) => {
        if (category === "The Eiffel Tower") throw new Error("HTTP 503");
        return fakeResult(category);
      },
    });
    expect(outcomes[1]).toEqual({
      category: "The Eiffel Tower",
      status: "failed",
      error: "HTTP 503",
      attempts: 4,
    });
    expect(runs.filter((c) => c === "The Eiffel Tower")).toHaveLength(4);
    expect(waits).toEqual([2000, 4000, 8000]);
    expect(outcomes.map((o) => o.status)).toEqual(["written", "failed", "written"]);
    expect(await readdir(dir)).not.toContain("the-eiffel-tower.json");
    expect(indexed).toEqual(["cat", "bicycle"]);
    expect(logs).toContainEqual("The Eiffel Tower: attempt 1 failed (HTTP 503); retrying in 2 s");
  });

  it("writes a category that succeeds on a retry", async () => {
    let failures = 2;
    const { outcomes } = await build({
      categories: ["cat"],
      run: async (category) => {
        if (failures-- > 0) throw new Error("socket hang up");
        return fakeResult(category);
      },
    });
    expect(outcomes[0]).toMatchObject({ category: "cat", status: "written", attempts: 3 });
    expect(waits).toEqual([2000, 4000]);
  });

  it("does not write a category with no drawings", async () => {
    const { outcomes, indexed } = await build({
      categories: ["cat"],
      run: async (category) => fakeResult(category, 0),
    });
    expect(outcomes[0]).toEqual({
      category: "cat",
      status: "failed",
      error: "no drawings passed the filters",
      attempts: 1,
    });
    expect(indexed).toEqual([]);
  });

  it("leaves index.json alone on a rerun that changes no data", async () => {
    await build();
    const rerun = await build({ now: () => new Date("2026-12-25T10:00:00Z") });
    expect(rerun.outcomes.map((o) => o.status)).toEqual(["skipped", "skipped", "skipped"]);
    expect(rerun.index.rewritten).toBe(false);
    expect(await readJson("index.json")).toMatchObject({ generatedAt: "2026-12-18T10:00:00.000Z" });
    expect(reportLines(rerun, [], 0)[2]).toBe(
      `index.json lists 3 categories, dataHash ${rerun.index.index.dataHash} ` +
        "(unchanged since 2026-12-18T10:00:00.000Z, so not rewritten).",
    );
  });

  it("leaves rejected doodles out, and takes nothing else in their place", async () => {
    const rejects = new Set(["cat/7", "cat/9", "bicycle/12"]);
    const run = async (category: string) => {
      const result = fakeResult(category, 12);
      result.selection.chosen.forEach((one, i) => (one.id = String(i)));
      return result;
    };
    const ids = async (name: string) =>
      ((await readJson(name)) as CategoryData).drawings.map(({ id }) => id);
    const built = await build({ rejects, run });
    expect(built.outcomes.map((o) => o.status !== "failed" && o.rejected)).toEqual([2, 0, 0]);
    expect(await ids("cat.json")).toEqual(["0", "1", "2", "3", "4", "5", "6", "8", "10", "11"]);
    expect(await ids("bicycle.json")).toHaveLength(12);
    expect(reportLines(built, [], 0)).toContain("Rejected doodles taken out: cat (2).");
  });

  it("takes them out of a file that is there, as a rebuild would, without a download", async () => {
    const rejects = new Set(["cat/cat-1", "The Eiffel Tower/The Eiffel Tower-0"]);
    await build();
    const before = await readJson("index.json");
    runs = [];
    const { outcomes, index } = await build({ rejects });
    expect(runs).toEqual([]);
    expect(outcomes).toEqual([
      { category: "cat", status: "skipped", rejected: 1 },
      { category: "The Eiffel Tower", status: "skipped", rejected: 1 },
      { category: "bicycle", status: "skipped", rejected: 0 },
    ]);
    expect(index.rewritten).toBe(true);
    expect(await readJson("index.json")).not.toEqual(before);
    const text = await readFile(join(dir, "cat.json"), "utf8");
    expect((JSON.parse(text) as CategoryData).drawings).toHaveLength(29);
    expect(logs).toContainEqual(
      expect.stringMatching(/cat: skipped.*; took 1 rejected out of it$/),
    );
    expect(logs).toContainEqual(expect.stringMatching(/bicycle: skipped.*\(--force rebuilds\)$/));
    // Nothing left to take out: nothing is written, not even the same again.
    const file = new URL("cat.json", outDir);
    const { mtimeMs } = await stat(file);
    const again = await build({ rejects });
    expect((await stat(file)).mtimeMs).toBe(mtimeMs);
    expect(again.index.rewritten).toBe(false);
    expect(again.outcomes.map((o) => o.status !== "failed" && o.rejected)).toEqual([0, 0, 0]);
    expect(reportLines(again, [], 0).join()).not.toContain("Rejected doodles");
    await build({ rejects, force: true });
    expect(await readFile(join(dir, "cat.json"), "utf8")).toBe(text);
  });

  it("fails a category whose every doodle is rejected, and leaves its file", async () => {
    const run = async (category: string) => fakeResult(category, 1);
    await build({ categories: ["cat"], run });
    const rejects = new Set(["cat/cat-0"]);
    for (const force of [false, true]) {
      const { outcomes } = await build({ categories: ["cat"], run, rejects, force });
      expect(outcomes[0]).toMatchObject({ category: "cat", status: "failed" });
      expect(outcomes[0]).toHaveProperty("error", expect.stringContaining("every doodle"));
      expect(await readJson("cat.json")).toHaveProperty("drawings.length", 1);
    }
  });

  it("removes temp files left by an interrupted run", async () => {
    await writeFile(join(dir, "cat.json.4242.tmp"), "half a fi");
    await build({ categories: [] });
    expect(await readdir(dir)).toEqual(["index.json"]);
  });
});

describe("dataFileSizes and reportLines", () => {
  it("summarizes counts, downloads, sizes, short categories, failures and rejections", async () => {
    await writeFile(join(dir, "bicycle.json"), "x".repeat(5000));
    let catAttempts = 0;
    const report = await build({
      run: async (category) => {
        if (category === "cat" && catAttempts++ === 0) throw new Error("timeout");
        if (category === "The Eiffel Tower") throw new Error("HTTP 503");
        return fakeResult(category, 12, 1_500_000);
      },
    });
    const sizes = await dataFileSizes(outDir, report.indexed);
    expect(sizes.map((f) => f.name)).toEqual(["bicycle.json", "cat.json", "index.json"]);

    expect(reportLines(report, sizes, 125_400)).toEqual([
      "3 categories in 2m 5s: 1 written, 1 skipped (already built), 1 failed.",
      "Downloaded 1.50 MB for the 1 built this run; succeeded after retrying: cat (2 attempts).",
      `index.json lists 2 categories, dataHash ${report.index.index.dataHash} (rewritten).`,
      `Output: 3 files, ${((5000 + sizes[1]!.bytes + sizes[2]!.bytes) / 1e6).toFixed(2)} MB.`,
      `Largest: bicycle.json 5.0 KB, cat.json ${(sizes[1]!.bytes / 1000).toFixed(1)} KB, ` +
        `index.json ${(sizes[2]!.bytes / 1000).toFixed(1)} KB.`,
      "Fewer than 30 drawings: cat (12).",
      "Failed (1; rerun to retry just these):\n  The Eiffel Tower: HTTP 503",
      "Filters rejected > 50.0% of recognized lines: none of 1 categories.",
    ]);
  });
});
