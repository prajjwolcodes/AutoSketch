// The icon data in apps/api/public/data/icons/ as committed: consistent with itself, with
// review/deny.json and data/lettering.json, in the format the API serves (spec 08 §4), and what
// `build-data` makes of the sets today. All but Lucide's part, whose metadata needs the network;
// `build-data` prints the same dataHash when the inputs haven't changed.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { IconBucket, IconIndex } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { applyAllowList, readAllowList } from "./allow";
import { creditArtists, readAuthorList } from "./authors";
import { buildIconData, drawingProblem, ICON_DATA_VERSION, ICONS_DIR, KEY } from "./build";
import { CREDITS_FILE, creditsText } from "./credits";
import { readDenyList } from "./deny";
import { readLetteringList } from "./filter";
import { loadChecks, loadSets } from "./load";
import { SETS } from "./sets";

const index = JSON.parse(await readFile(new URL("index.json", ICONS_DIR), "utf8")) as IconIndex;
const bucketNames = (await readdir(ICONS_DIR)).filter((n) => /^.\.json$/.test(n)).sort();
const bucketBytes = await Promise.all(bucketNames.map((n) => readFile(new URL(n, ICONS_DIR))));
const buckets = bucketBytes.map((b) => JSON.parse(b.toString("utf8")) as IconBucket);
const lists = buckets.flatMap((b) => Object.entries(b.icons));
/** Every icon under every key: the first and the further ones. */
const served = lists.flatMap(([key, icons]) => icons.map((icon) => [key, icon] as const));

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
      expect(set.licenceUrl).toMatch(/^https:\/\/github\.com\/.+\/(LICENSE|license\.txt)$/);
    }
    // Game Icons' licence asks for the artists, not the project (spec 08 §6).
    expect(index.sets.find((s) => s.prefix === "game-icons")?.attribution).toBe(
      "Game Icons by Lorc, Delapouite and contributors, CC-BY-3.0",
    );
  });

  it("credits the artist of every icon under a CC BY licence, in the index and the extension", async () => {
    const plain = index.sets.map((set) => ({ ...set, authors: undefined }));
    const named = bucketNames.map((name, i): [string, IconBucket] => [name[0]!, buckets[i]!]);
    const sets = creditArtists({ sets: plain, buckets: named }, await readAuthorList());
    expect(index.sets).toEqual(sets);
    const game = index.sets.find((s) => s.prefix === "game-icons")!;
    const ids = new Set(served.filter(([, e]) => e.set === "game-icons").map(([, e]) => e.icon));
    expect(game.authors!.reduce((sum, { icons }) => sum + icons, 0)).toBe(ids.size);
    expect(await readFile(CREDITS_FILE, "utf8")).toBe(creditsText(index.sets));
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
    expect(lists.map(([k]) => k)).toEqual(index.keys);
    buckets.forEach((bucket, i) => {
      for (const key of Object.keys(bucket.icons)) expect(`${key[0]}.json`).toBe(bucketNames[i]);
    });
  });

  it("each key: at least one icon, no set twice, in the sets' order", () => {
    const order = index.sets.map((s) => s.prefix);
    const bad = lists.filter(([, icons]) => {
      const ranks = icons.map((e) => order.indexOf(e.set));
      return icons.length === 0 || ranks.some((rank, i) => rank <= (ranks[i - 1] ?? -1));
    });
    expect(bad.map(([key]) => key)).toEqual([]);
    expect(lists.filter(([, icons]) => icons.length > 1).length).toBeGreaterThan(1000);
  });

  it("serves no icon the review rejected, and carries the rejected words as deniedWords", async () => {
    const deny = await readDenyList();
    expect(index.deniedWords).toEqual(deny.words);
    const rejected = new Set(deny.icons);
    expect(served.filter(([, e]) => rejected.has(`${e.set}:${e.icon}`))).toEqual([]);
  });

  it("serves no icon the lettering list drops", async () => {
    const lettering = await readLetteringList();
    expect(served.filter(([, e]) => `${e.set}:${e.icon}` in lettering)).toEqual([]);
  });

  it("has the other sets' icons as build-data makes them now: nothing missing, nothing extra", async () => {
    const other = (id: string) => !id.startsWith("lucide:");
    const allow = await readAllowList();
    const sets = applyAllowList(await loadSets(SETS), allow).filter(
      ({ config }) => config.prefix !== "lucide",
    );
    const { filter, lettering, deny } = await loadChecks(sets, allow);
    const built = buildIconData({
      sets,
      info: index.sets.filter((s) => s.prefix !== "lucide"),
      filter,
      lettering: Object.fromEntries(Object.entries(lettering).filter(([id]) => other(id))),
      deny: { ...deny, icons: deny.icons.filter(other) },
    });
    const expected = built.buckets.flatMap(([, bucket]) => Object.entries(bucket.icons));
    const committed = new Map(
      lists.map(([key, icons]) => [key, icons.filter((icon) => icon.set !== "lucide")]),
    );
    const differ = expected.filter(
      ([key, icons]) => JSON.stringify(icons) !== JSON.stringify(committed.get(key)),
    );
    expect(differ.map(([key]) => key)).toEqual([]);
    expect(expected).toHaveLength([...committed.values()].filter((l) => l.length > 0).length);
  }, 60_000);

  it("every drawing is in the format and within the limits", () => {
    const sets = new Set(index.sets.map((s) => s.prefix));
    const bad = served.flatMap(([key, e]) => {
      const problem = sets.has(e.set) ? drawingProblem(e.strokes) : `set ${e.set}`;
      return problem === null ? [] : [`${key}: ${problem}`];
    });
    expect(bad).toEqual([]);
  });
});
