import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DENY_FILE,
  denyRevision,
  emptyDenyList,
  formatDenyList,
  parseDenyList,
  readDenyList,
  writeDenyList,
} from "./deny";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "deny-"));
  dirs.push(dir);
  return dir;
}

describe("parseDenyList", () => {
  it("normalizes words, sorts both lists and drops duplicates", () => {
    expect(
      parseDenyList({
        version: 1,
        words: ["Virtual Reality", "background", "BACKGROUND", "Café"],
        icons: ["tabler:lane", "lucide:coins", "tabler:lane"],
      }),
    ).toEqual({
      version: 1,
      words: ["background", "cafe", "virtual reality"],
      icons: ["lucide:coins", "tabler:lane"],
    });
  });

  it("refuses anything else whole", () => {
    expect(() => parseDenyList([])).toThrow(/object/);
    expect(() => parseDenyList({ version: 2, words: [], icons: [] })).toThrow(/version/);
    expect(() => parseDenyList({ version: 1, words: [], icons: [], extra: 1 })).toThrow(/extra/);
    expect(() => parseDenyList({ version: 1, words: [1], icons: [] })).toThrow(/words/);
    expect(() => parseDenyList({ version: 1, words: [], icons: "x" })).toThrow(/icons/);
    expect(() => parseDenyList({ version: 1, words: ["?!"], icons: [] })).toThrow(/not a word/);
    expect(() => parseDenyList({ version: 1, words: [], icons: ["lock"] })).toThrow(/<set>:<icon>/);
    expect(() => parseDenyList({ version: 1, words: [], icons: ["Tabler:Lock"] })).toThrow();
  });
});

describe("formatDenyList", () => {
  it("writes one entry per line, and empty lists inline", () => {
    expect(formatDenyList(emptyDenyList())).toBe(
      '{\n  "version": 1,\n  "words": [],\n  "icons": []\n}\n',
    );
    expect(formatDenyList({ version: 1, words: ["a b"], icons: ["ph:x", "tabler:y"] })).toBe(
      '{\n  "version": 1,\n  "words": [\n    "a b"\n  ],\n  "icons": [\n    "ph:x",\n    "tabler:y"\n  ]\n}\n',
    );
  });
});

describe("readDenyList and writeDenyList", () => {
  it("round-trips through the file, and a missing file reads as empty", async () => {
    const file = join(await tempDir(), "deny.json");
    expect(await readDenyList(file)).toEqual(emptyDenyList());
    const list = parseDenyList({ version: 1, words: ["north"], icons: ["tabler:lane"] });
    await writeDenyList(list, file);
    expect(await readDenyList(file)).toEqual(list);
    expect(await readFile(file, "utf8")).toBe(formatDenyList(list));
  });

  it("refuses a malformed file instead of treating it as empty", async () => {
    const file = join(await tempDir(), "deny.json");
    await writeDenyList(emptyDenyList(), file);
    await import("node:fs/promises").then((fs) => fs.writeFile(file, '{"version":1}'));
    await expect(readDenyList(file)).rejects.toThrow(/words/);
  });

  it("the committed review/deny.json is valid and already in its written form", async () => {
    const list = await readDenyList(DENY_FILE);
    expect(await readFile(DENY_FILE, "utf8")).toBe(formatDenyList(list));
  });
});

describe("denyRevision", () => {
  it("is a 16-hex fingerprint of the entries, the same however the file was spelled", () => {
    const a = parseDenyList({ version: 1, words: ["Ring", "new"], icons: ["tabler:lane"] });
    const b = parseDenyList({ version: 1, words: ["new", "ring", "ring"], icons: ["tabler:lane"] });
    expect(denyRevision(a)).toMatch(/^[0-9a-f]{16}$/);
    expect(denyRevision(a)).toBe(denyRevision(b));
  });

  it("changes with any entry", () => {
    const base = parseDenyList({ version: 1, words: ["new"], icons: ["tabler:lane"] });
    const revisions = new Set([
      denyRevision(base),
      denyRevision(emptyDenyList()),
      denyRevision({ ...base, words: [] }),
      denyRevision({ ...base, icons: ["tabler:lane", "tabler:robot"] }),
    ]);
    expect(revisions.size).toBe(4);
  });
});
