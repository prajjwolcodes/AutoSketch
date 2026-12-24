import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { emptyList, formatList, parseList } from "@autosketch/icons/review-list";
import { afterEach, describe, expect, it } from "vitest";
import { readRejects, rejectEntry, REJECTS, REJECTS_FILE } from "./rejects";

const list = (colours: unknown[], scenes: unknown[] = []) =>
  parseList(REJECTS, { version: 1, colours, scenes });

describe("the list of rejects", () => {
  it("says for a drawing which colours or which scene were wrong", () => {
    expect(rejectEntry("tabler:cat", ["Orange", "White"])).toBe("tabler:cat = Orange + White");
    expect(rejectEntry("quickdraw:cat/12", "pet")).toBe("quickdraw:cat/12 = pet");
  });

  it("takes icons, all doodles of a category, and one doodle", () => {
    const colours = [
      "quickdraw:The Eiffel Tower = Gray",
      "ph:cat = White",
      "quickdraw:t-shirt/5 = Red",
    ];
    expect(list(colours, ["ph:cat = pet"])).toEqual({
      version: 1,
      colours: [...colours].sort(),
      scenes: ["ph:cat = pet"],
    });
  });

  it.each<[string, unknown[], unknown[]]>([
    ["a colour that the game doesn't have", ["tabler:cat = Tan"], []],
    ["one of two that it doesn't have", ["tabler:cat = Orange + Tan"], []],
    ["no colour", ["tabler:cat"], []],
    ["no drawing", ["= Orange"], []],
    ["a word instead of a drawing", ["cat = Orange"], []],
    ["two colours in one entry", ["tabler:cat = Orange = White"], []],
    ["a colour among the scenes", [], ["tabler:cat = Orange"]],
    ["something else than text", [12], []],
  ])("refuses %s", (_, colours, scenes) => {
    expect(() => list(colours, scenes)).toThrow(/^colour rejects: /);
  });
});

describe("readRejects", () => {
  let dir: string | null = null;
  afterEach(async () => {
    if (dir !== null) await rm(dir, { recursive: true, force: true });
    dir = null;
  });

  it("reads the file; without one nothing is rejected; a bad one stops the run", async () => {
    dir = await mkdtemp(join(tmpdir(), "rejects-"));
    const file = pathToFileURL(join(dir, "rejects.json"));
    expect(readRejects(file)).toEqual({ version: 1, colours: [], scenes: [] });
    await writeFile(file, formatList(REJECTS, list(["ph:cat = Orange"])));
    expect(readRejects(file).colours).toEqual(["ph:cat = Orange"]);
    await writeFile(file, '{"version":1,"colours":["ph:cat"]}');
    expect(() => readRejects(file)).toThrow("colour rejects");
  });

  it("the committed list, once there is one, is valid and in its written form", () => {
    if (!existsSync(REJECTS_FILE)) return expect(readRejects()).toEqual(emptyList(REJECTS));
    expect(readFileSync(REJECTS_FILE, "utf8")).toBe(formatList(REJECTS, readRejects()));
  });
});
