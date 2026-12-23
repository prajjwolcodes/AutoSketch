import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyAllowList, parseAllowList, readAllowList } from "./allow";
import { loadSets } from "./load";
import { SETS, type CleanIndex, type SetConfig } from "./sets";

const names = (list: unknown[], extra: object = {}) => ({ version: 1, names: list, ...extra });

describe("parseAllowList", () => {
  it("takes sorted <set>:<name> entries", () => {
    expect([...parseAllowList(names(["mdi:whiskey", "tabler:stopwatch"]))]).toEqual([
      "mdi:whiskey",
      "tabler:stopwatch",
    ]);
    expect(parseAllowList(names([])).size).toBe(0);
  });

  it("refuses anything else, so a bad edit never half-applies", () => {
    expect(() => parseAllowList(names(["tabler:spray", "mdi:tea"]))).toThrow(
      /mdi:tea is out of order or twice \(after tabler:spray\)/,
    );
    expect(() => parseAllowList(names(["mdi:tea", "mdi:tea"]))).toThrow(/twice/);
    expect(() => parseAllowList(names(["whiskey"]))).toThrow(/"whiskey" is not <set>:<name>/);
    expect(() => parseAllowList(names(["mdi:Whiskey"]))).toThrow(/not <set>:<name>/);
    expect(() => parseAllowList(names([7]))).toThrow(/7 is not/);
    expect(() => parseAllowList({ version: 2, names: [] })).toThrow(/version must be 1/);
    expect(() => parseAllowList({ version: 1 })).toThrow(/names must be a list/);
    expect(() => parseAllowList(names([], { icons: [] }))).toThrow(/unknown field icons/);
    expect(() => parseAllowList([])).toThrow(/expected an object/);
    expect(() => parseAllowList(null)).toThrow(/expected an object/);
  });

  it("a missing or unreadable file stops the run: without it the sets would lose names", async () => {
    const dir = await mkdtemp(join(tmpdir(), "icons-allow-"));
    try {
      await expect(readAllowList(join(dir, "allow.json"))).rejects.toThrow(/ENOENT/);
      await writeFile(join(dir, "allow.json"), "{");
      await expect(readAllowList(join(dir, "allow.json"))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("applyAllowList", () => {
  const set = (prefix: string, icons: Record<string, string>, config: Partial<SetConfig> = {}) => ({
    config: { prefix, styles: [""], ...config },
    index: new Map(
      Object.entries(icons).map(([name, icon]) => [name, { icon, viaAlias: name !== icon }]),
    ) satisfies CleanIndex,
  });
  const tabler = set("tabler", { stopwatch: "stopwatch", lock: "lock" });
  const mdi = set(
    "mdi",
    { search: "magnify", magnify: "magnify", menu: "menu" },
    { allowListOnly: true },
  );

  it("leaves an allow-list-only set its allowed names, and the others all theirs", () => {
    const [first, second] = applyAllowList(
      [tabler, mdi],
      new Set(["mdi:search", "tabler:stopwatch"]),
    );
    expect([...first!.index.keys()]).toEqual(["stopwatch", "lock"]);
    // By name: the same icon's other names aren't allowed with it.
    expect([...second!.index]).toEqual([["search", { icon: "magnify", viaAlias: true }]]);
    expect(mdi.index.size).toBe(3); // the set given isn't changed
  });

  it("without entries, an allow-list-only set has no names", () => {
    expect(applyAllowList([mdi], new Set())[0]!.index.size).toBe(0);
  });

  it("refuses a name its set doesn't have, or a set that isn't shipped", () => {
    expect(() => applyAllowList([tabler, mdi], new Set(["mdi:serch"]))).toThrow(
      /mdi:serch: the set has no such name/,
    );
    expect(() => applyAllowList([tabler], new Set(["mdi:search"]))).toThrow(/no shipped set mdi/);
  });
});

describe("data/allow.json", () => {
  it("is valid, and every entry is a name of its set", async () => {
    const allow = await readAllowList();
    const sets = await loadSets(SETS);
    expect(() => applyAllowList(sets, allow)).not.toThrow();
  });
});
