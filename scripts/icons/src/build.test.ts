import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { IconIndex, IconSetInfo, Stroke } from "@autosketch/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildIconData,
  drawingProblem,
  iconDataHash,
  jsonText,
  setInfo,
  writeIconData,
  type BuildInputs,
  type IconData,
} from "./build";
import type { LoadedSet } from "./coverage";
import { emptyDenyList, type DenyList } from "./deny";
import type { IconFilter } from "./filter";
import { buildCleanIndex, type IconifyInfo, type IconSet } from "./sets";

const square = '<path fill="none" stroke="#000" d="M2 2h20v20H2z"/>';
const line = '<path fill="none" stroke="#000" d="M2 2L22 22"/>';

function loaded(
  prefix: string,
  icons: Record<string, string>,
  info: Partial<IconifyInfo> = {},
): LoadedSet {
  const set: IconSet = {
    info: {
      name: prefix.toUpperCase(),
      version: "1.0.0",
      author: { name: `${prefix} author` },
      license: { title: "MIT", spdx: "MIT", url: `https://example.com/${prefix}/LICENSE` },
      ...info,
    },
    metadata: {},
    json: {
      prefix,
      width: 24,
      height: 24,
      icons: Object.fromEntries(Object.entries(icons).map(([k, body]) => [k, { body }])),
    },
  };
  const config = { prefix, styles: [""] };
  return { config, set, index: buildCleanIndex(set, config) };
}

function inputs(sets: LoadedSet[], extra: Partial<BuildInputs> = {}): BuildInputs {
  return {
    sets,
    info: sets.map((s) => setInfo(s, { packageVersion: "9.9.9" })),
    filter: () => null,
    lettering: {},
    deny: emptyDenyList(),
    ...extra,
  };
}

/** The ids of a key's icons, in order; empty for a key that isn't served. */
const iconsOf = (data: IconData, key: string): string[] =>
  (data.buckets.find(([c]) => c === key[0])?.[1].icons[key] ?? []).map(
    ({ set, icon }) => `${set}:${icon}`,
  );

const first = loaded("one", { cat: square, dog: square, bolt: square, broken: "<defs/>" });
const second = loaded("two", { cat: line, dog: line, broken: line, fish: line, ring: line });

describe("setInfo", () => {
  it("takes the set's own metadata, and another version where Iconify states none", () => {
    expect(setInfo(first, { packageVersion: "1.2.3" })).toEqual({
      prefix: "one",
      name: "ONE",
      version: "1.0.0",
      package: "@iconify-json/one@1.2.3",
      author: "one author",
      licence: "MIT",
      licenceUrl: "https://example.com/one/LICENSE",
      attribution: "ONE by one author, MIT",
    } satisfies IconSetInfo);
    const unversioned = loaded("lucide", {}, { version: undefined });
    expect(
      setInfo(unversioned, { packageVersion: "1.2.168", upstreamVersion: "1.94.0" }).version,
    ).toBe("1.94.0");
    // Neither Iconify nor upstream: the Iconify package's own (Game Icons, spec 08 §1).
    expect(setInfo(unversioned, { packageVersion: "1.2.168" }).version).toBe("1.2.168");
    expect(setInfo(first, { packageVersion: "1", upstreamVersion: "2.0.0" }).version).toBe("1.0.0");
  });

  it("credits the artists where the config names them", () => {
    const game = { ...first, config: { ...first.config, author: "Lorc and others" } };
    expect(setInfo(game, { packageVersion: "1" })).toMatchObject({
      author: "Lorc and others",
      attribution: "ONE by Lorc and others, MIT",
    });
  });
});

describe("buildIconData", () => {
  it("serves each key from the first set whose icon converts, in set order", () => {
    const data = buildIconData(inputs([first, second]));
    expect(data.keys).toEqual(["bolt", "broken", "cat", "dog", "fish", "ring"]);
    expect(iconsOf(data, "cat")).toEqual(["one:cat", "two:cat"]); // both kept, in set order
    expect(iconsOf(data, "bolt")).toEqual(["one:bolt"]);
    expect(iconsOf(data, "broken")).toEqual(["two:broken"]); // one's uses <defs>
    expect(iconsOf(data, "fish")).toEqual(["two:fish"]);
    const cat = data.buckets.find(([c]) => c === "c")![1].icons.cat!;
    expect(cat[0]!.strokes).toEqual([
      [
        [0, 255, 255, 0, 0],
        [0, 0, 255, 255, 0],
      ],
    ]);
    expect(cat[1]!.strokes).toEqual([
      [
        [0, 255],
        [0, 255],
      ],
    ]);
    expect(data.counts.one).toMatchObject({ names: 4, served: 3, later: 0, notDrawable: 1 });
    expect(data.counts.two).toMatchObject({ names: 5, served: 3, later: 2 });
  });

  it("puts the sets in their given order, whichever has the key's only or best icon", () => {
    const data = buildIconData(inputs([second, first]));
    expect(iconsOf(data, "cat")).toEqual(["two:cat", "one:cat"]);
    expect(iconsOf(data, "bolt")).toEqual(["one:bolt"]);
  });

  it("puts each key in the bucket of its first character, buckets and keys sorted", () => {
    const data = buildIconData(inputs([first, second]));
    expect(data.buckets.map(([c]) => c)).toEqual(["b", "c", "d", "f", "r"]);
    expect(Object.keys(data.buckets[0]![1].icons)).toEqual(["bolt", "broken"]);
  });

  it("asks the filter about each key by its name, not only the icon's", () => {
    // One icon under two names (an Iconify alias), of which the filter passes one.
    const set = loaded("one", { magnify: square });
    set.index.set("search", { icon: "magnify", viaAlias: true });
    const filter: IconFilter = (_prefix, _icon, name) =>
      name === "search" ? null : { kind: "category", categories: ["System"] };
    const data = buildIconData(inputs([set], { filter }));
    expect(data.keys).toEqual(["search"]);
    expect(iconsOf(data, "search")).toEqual(["one:magnify"]);
  });

  it("skips icons the filter drops, by category and by lettering, for the next set's", () => {
    const filter: IconFilter = (prefix, icon) =>
      prefix === "one" && icon === "cat"
        ? { kind: "category", categories: ["system"] }
        : prefix === "one" && icon === "dog"
          ? { kind: "lettering", why: "shows A" }
          : null;
    const data = buildIconData(inputs([first, second], { filter }));
    expect(iconsOf(data, "cat")).toEqual(["two:cat"]);
    expect(iconsOf(data, "dog")).toEqual(["two:dog"]);
    expect(data.counts.one).toMatchObject({ category: 1, lettering: 1, served: 1 });
    expect(data.counts.two).toMatchObject({ served: 5, later: 0 });
  });

  it("honours the deny list: a rejected icon makes way for the next set's, or for none", () => {
    const deny: DenyList = { version: 1, words: [], icons: ["one:cat", "two:fish"] };
    const data = buildIconData(inputs([first, second], { deny }));
    expect(data.keys).toEqual(["bolt", "broken", "cat", "dog", "ring"]);
    expect(iconsOf(data, "cat")).toEqual(["two:cat"]);
    expect(iconsOf(data, "dog")).toEqual(["one:dog", "two:dog"]);
    expect(data.counts.one!.deniedIcon).toBe(1);
  });

  it("passes rejected words on, and leaves their icons for the words that borrow them", () => {
    const deny: DenyList = { version: 1, words: ["ring", "bolt"], icons: [] };
    const data = buildIconData(inputs([first, second], { deny }));
    expect(data.deniedWords).toEqual(["bolt", "ring"]);
    expect(data.buckets).toEqual(buildIconData(inputs([first, second])).buckets);
    expect(iconsOf(data, "ring")).toEqual(["two:ring"]);
  });

  it("refuses a set whose licence isn't on the allowlist", () => {
    const gpl = loaded("gpl", { cat: square }, { license: { title: "GPL", spdx: "GPL-3.0" } });
    expect(() =>
      buildIconData({ ...inputs([first]), sets: [gpl], info: inputs([first]).info }),
    ).toThrow(/set info is for one/);
    const info = [{ ...setInfo(first, { packageVersion: "1" }), prefix: "gpl" }];
    expect(() => buildIconData({ ...inputs([first]), sets: [gpl], info })).toThrow(
      /gpl: licence "GPL" \(GPL-3.0\) is not on the allowlist/,
    );
  });

  it("refuses deny and lettering entries that name no shipped icon, so a typo can't hide", () => {
    expect(() =>
      buildIconData(inputs([first], { deny: { version: 1, words: [], icons: ["one:kat"] } })),
    ).toThrow(/rejects one:kat, which no shipped set has/);
    expect(() =>
      buildIconData(inputs([first], { deny: { version: 1, words: [], icons: ["six:cat"] } })),
    ).toThrow(/six:cat/);
    expect(() => buildIconData(inputs([first], { lettering: { "one:dgo": "A" } }))).toThrow(
      /lettering\.json lists one:dgo/,
    );
  });

  it("names the icon when converting it fails unexpectedly", () => {
    const set = loaded("one", { cat: square });
    Object.defineProperty(set.set.json.icons, "cat", {
      get: () => {
        throw new TypeError("boom");
      },
    });
    expect(() => buildIconData(inputs([set]))).toThrow(/^one:cat: boom$/);
  });
});

describe("drawingProblem", () => {
  const stroke = (n: number, v = 10): Stroke => [Array(n).fill(v), Array(n).fill(v)];
  it("accepts the format within the limits, and names what is wrong otherwise", () => {
    expect(drawingProblem([stroke(2)])).toBeNull();
    expect(drawingProblem([stroke(1)])).toMatch(/1 points/);
    expect(drawingProblem(Array.from({ length: 25 }, () => stroke(16)))).toBeNull(); // 400
    expect(drawingProblem(Array.from({ length: 25 }, () => stroke(17)))).toMatch(/425 points/);
    expect(drawingProblem(Array.from({ length: 50 }, () => stroke(2)))).toBeNull();
    expect(drawingProblem(Array.from({ length: 51 }, () => stroke(2)))).toMatch(/51 strokes/);
    expect(drawingProblem([])).toMatch(/0 strokes/);
    expect(drawingProblem([[[1, 2], [1]]])).toMatch(/2\/1 x\/y/);
    expect(drawingProblem([[[], []], stroke(2)])).toMatch(/0\/0/);
    expect(drawingProblem([stroke(2, 255)])).toBeNull();
    expect(drawingProblem([stroke(2, 256)])).toMatch(/coordinate 256/);
    expect(drawingProblem([stroke(2, -1)])).toMatch(/coordinate -1/);
    expect(drawingProblem([stroke(2, 1.5)])).toMatch(/coordinate 1.5/);
  });
});

describe("writeIconData", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });
  const tempDir = async (): Promise<URL> => {
    const dir = await mkdtemp(join(tmpdir(), "icons-build-"));
    dirs.push(dir);
    return pathToFileURL(`${dir}/`);
  };
  const files = async (dir: URL): Promise<Record<string, string>> => {
    const out: Record<string, string> = {};
    for (const name of (await readdir(dir)).sort())
      out[name] = await readFile(new URL(name, dir), "utf8");
    return out;
  };
  const t1 = new Date("2026-12-23T10:00:00Z");
  const t2 = new Date("2026-12-24T10:00:00Z");

  it("writes a bucket per character and index.json, as compact JSON with a final newline", async () => {
    const dir = await tempDir();
    const data = buildIconData(inputs([first, second]));
    const written = await writeIconData(dir, data, t1);
    const out = await files(dir);
    expect(Object.keys(out)).toEqual([
      "b.json",
      "c.json",
      "d.json",
      "f.json",
      "index.json",
      "r.json",
    ]);
    expect(out["c.json"]).toBe(jsonText(data.buckets[1]![1]));
    const index = JSON.parse(out["index.json"]!) as IconIndex;
    expect(index).toEqual({
      version: 2,
      dataHash: iconDataHash(data),
      generatedAt: "2026-12-23T10:00:00.000Z",
      sets: data.sets,
      keys: data.keys,
      deniedWords: [],
    });
    expect(index.dataHash).toMatch(/^[0-9a-f]{16}$/);
    expect(written).toMatchObject({ rewritten: true, removed: [] });
    expect(written.files.map((f) => f.name)).toEqual([
      "b.json",
      "c.json",
      "d.json",
      "f.json",
      "r.json",
    ]);
  });

  it("is deterministic: the same inputs give the same bytes, and generatedAt keeps its time", async () => {
    const a = await tempDir();
    const b = await tempDir();
    await writeIconData(a, buildIconData(inputs([first, second])), t1);
    const before = await files(a);
    const again = await writeIconData(a, buildIconData(inputs([first, second])), t2);
    expect(again.rewritten).toBe(false);
    expect(again.index.generatedAt).toBe("2026-12-23T10:00:00.000Z");
    expect(await files(a)).toEqual(before);
    await writeIconData(b, buildIconData(inputs([first, second])), t1);
    expect(await files(b)).toEqual(before);
  });

  it("rewrites index.json when anything else changes, even only the denied words", async () => {
    const dir = await tempDir();
    const plain = buildIconData(inputs([first, second]));
    await writeIconData(dir, plain, t1);
    const denied = buildIconData(
      inputs([first, second], { deny: { version: 1, words: ["ring"], icons: [] } }),
    );
    expect(denied.buckets).toEqual(plain.buckets);
    const written = await writeIconData(dir, denied, t2);
    expect(written.rewritten).toBe(true);
    expect(written.index.dataHash).not.toBe(iconDataHash(plain));
    expect(written.index).toMatchObject({ generatedAt: t2.toISOString(), deniedWords: ["ring"] });
  });

  it("rewrites index.json when only a set's metadata changes", async () => {
    const dir = await tempDir();
    const data = buildIconData(inputs([first, second]));
    await writeIconData(dir, data, t1);
    const bumped = { ...data, sets: data.sets.map((s) => ({ ...s, package: `${s.package}-1` })) };
    const written = await writeIconData(dir, bumped, t2);
    expect(written.rewritten).toBe(true);
    expect(written.index.dataHash).toBe(iconDataHash(data));
    expect(written.index.generatedAt).toBe(t2.toISOString());
  });

  it("deletes buckets left without keys, and leaves other files alone", async () => {
    const dir = await tempDir();
    await writeIconData(dir, buildIconData(inputs([first, second])), t1);
    await writeFile(new URL("NOTICE.txt", dir), "licences\n");
    const fewer = buildIconData(
      inputs([first, second], { deny: { version: 1, words: [], icons: ["two:fish", "two:ring"] } }),
    );
    const written = await writeIconData(dir, fewer, t2);
    expect(written.removed).toEqual(["f.json", "r.json"]);
    expect(Object.keys(await files(dir))).toEqual([
      "NOTICE.txt",
      "b.json",
      "c.json",
      "d.json",
      "index.json",
    ]);
  });
});
