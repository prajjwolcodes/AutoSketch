// The icon data in apps/api/public/data/icons/ as committed: consistent with itself, with
// review/deny.json and data/lettering.json, and in the format the API serves (spec 08 §4). It
// doesn't rebuild the data (that needs Lucide's metadata from the network); `build-data` prints
// the same dataHash when the inputs haven't changed.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { IconBucket, IconIndex } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { drawingProblem, ICON_DATA_VERSION, ICONS_DIR, KEY } from "./build";
import { readDenyList } from "./deny";
import { readLetteringList } from "./filter";
import { SETS } from "./sets";

const index = JSON.parse(await readFile(new URL("index.json", ICONS_DIR), "utf8")) as IconIndex;
const bucketNames = (await readdir(ICONS_DIR)).filter((n) => /^.\.json$/.test(n)).sort();
const bucketBytes = await Promise.all(bucketNames.map((n) => readFile(new URL(n, ICONS_DIR))));
const buckets = bucketBytes.map((b) => JSON.parse(b.toString("utf8")) as IconBucket);
const served = buckets.flatMap((b) => Object.entries(b.icons));

describe("committed icon data", () => {
  it("has only index.json, the buckets and NOTICE.txt", async () => {
    const other = (await readdir(ICONS_DIR)).filter(
      (n) => n !== "index.json" && n !== "NOTICE.txt" && !bucketNames.includes(n),
    );
    expect(other).toEqual([]);
    expect(bucketNames.length).toBeGreaterThan(20);
  });

  it("lists the shipped sets in order, with their licences", () => {
    expect(index.version).toBe(ICON_DATA_VERSION);
    expect(index.sets.map((s) => s.prefix)).toEqual(SETS.map((s) => s.prefix));
    for (const set of index.sets) {
      expect(set.attribution).toBe(`${set.name} by ${set.author}, ${set.licence}`);
      expect(set.package).toMatch(new RegExp(`^@iconify-json/${set.prefix}@\\d+\\.\\d+\\.\\d+$`));
      expect(set.licenceUrl).toMatch(/^https:\/\/github\.com\/.+\/LICENSE$/);
    }
  });

  it("has a dataHash over the bucket bytes and the denied words", () => {
    const hash = createHash("sha256");
    for (const bytes of bucketBytes) hash.update(bytes);
    hash.update(index.deniedWords.map((w) => `${w}\n`).join(""));
    expect(index.dataHash).toBe(hash.digest("hex").slice(0, 16));
    expect(Number.isNaN(Date.parse(index.generatedAt))).toBe(false);
  });

  it("keys: sorted, unique, well formed, and exactly the buckets' keys, each in its bucket", () => {
    expect(index.keys).toEqual([...new Set(index.keys)].sort());
    expect(index.keys.every((k) => KEY.test(k))).toBe(true);
    expect(served.map(([k]) => k)).toEqual(index.keys);
    buckets.forEach((bucket, i) => {
      for (const key of Object.keys(bucket.icons)) expect(`${key[0]}.json`).toBe(bucketNames[i]);
    });
  });

  it("serves nothing the review rejected, and carries its words as deniedWords", async () => {
    const deny = await readDenyList();
    expect(index.deniedWords).toEqual(deny.words);
    const rejected = new Set(deny.icons);
    expect(served.filter(([, e]) => rejected.has(`${e.set}:${e.icon}`))).toEqual([]);
    const deniedKeys = new Set(deny.words.map((w) => w.replace(/ /g, "-")));
    expect(index.keys.filter((k) => deniedKeys.has(k))).toEqual([]);
  });

  it("serves no icon the lettering list drops", async () => {
    const lettering = await readLetteringList();
    expect(served.filter(([, e]) => `${e.set}:${e.icon}` in lettering)).toEqual([]);
  });

  it("every drawing is in the format and within the limits", () => {
    const sets = new Set(index.sets.map((s) => s.prefix));
    const bad = served.flatMap(([key, e]) => {
      const problem = sets.has(e.set) ? drawingProblem(e.strokes) : `set ${e.set}`;
      return problem === null ? [] : [`${key}: ${problem}`];
    });
    expect(bad).toEqual([]);
  });
});
