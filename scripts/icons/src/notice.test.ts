import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { IconIndex, IconSetInfo } from "@autosketch/shared";
import { afterEach, describe, expect, it } from "vitest";
import { ICONS_DIR } from "./build";
import {
  authorLines,
  checkedNotice,
  formatSection,
  LICENCE_SOURCES,
  NOTICE_NAME,
  noticeProblems,
  parseNotice,
  sha256,
  withAuthorLines,
  type LicenceSource,
} from "./notice";
import { SETS } from "./sets";

const MIT = "MIT License\n\nCopyright (c) 2020 Someone\n\nPermission is hereby granted…";
const ISC = "ISC License\n\nCopyright (c) 2022 Others\n\nPermission to use, copy…";

const set = (prefix: string, licence: string): IconSetInfo => ({
  prefix,
  name: prefix.toUpperCase(),
  version: "1.0.0",
  package: `@iconify-json/${prefix}@1.0.0`,
  author: "A",
  licence,
  licenceUrl: `https://github.com/x/${prefix}/blob/main/LICENSE`,
  attribution: `${prefix.toUpperCase()} by A, ${licence}`,
});
const one = set("one", "MIT");
const two = set("two", "ISC");
const sources: Record<string, LicenceSource> = {
  one: { kind: "package", package: "pkg-one" },
  two: { kind: "pinned", urls: ["https://example.com/LICENSE"], sha256: sha256(ISC) },
};
const readPackage = async (name: string) => {
  if (name !== "pkg-one") throw new Error(name);
  return { text: `${MIT}\r\n` }; // CRLF and a final newline: compared normalized
};
const notice = (sections: string[]) => `Intro text.\n\n${sections.join("\n")}`;
const good = notice([
  formatSection(one, sources.one!, MIT, "2.0.0"),
  formatSection(two, sources.two!, ISC),
]);
const problems = (text: string, sets = [one, two]) =>
  noticeProblems(text, sets, { sources, readPackage });

describe("NOTICE.txt (spec 08 §6)", () => {
  it("parses each section's title and text", () => {
    const sections = parseNotice(good.replace(/\n/g, "\r\n"));
    expect([...sections.keys()]).toEqual(["one", "two"]);
    expect(sections.get("one")).toEqual({
      title: "## ONE (one) 1.0.0, MIT",
      authors: [],
      text: MIT,
    });
    expect(sections.get("two")!.text).toBe(ISC);
  });

  it("accepts each set's section with its source's text", async () => {
    expect(await problems(good)).toEqual([]);
  });

  it("refuses a set with no section, or no licence source", async () => {
    const onlyOne = notice([formatSection(one, sources.one!, MIT)]);
    expect(await problems(onlyOne)).toEqual(["two: NOTICE.txt has no section for it"]);
    expect(await problems(good, [one, two, set("three", "MIT")])).toEqual([
      "three: no licence source in src/notice.ts",
    ]);
  });

  it("refuses a section whose title doesn't match the set (another version)", async () => {
    expect(await problems(good, [{ ...one, version: "1.1.0" }, two])).toEqual([
      'one: section title "## ONE (one) 1.0.0, MIT", expected "## ONE (one) 1.1.0, MIT"',
    ]);
  });

  it("refuses a text that isn't the package's LICENSE, or doesn't have the pinned hash", async () => {
    const edited = good.replace("Someone", "Somebody").replace("Others", "Other people");
    expect(await problems(edited)).toEqual([
      "one: the text isn't pkg-one's LICENSE",
      "two: the text's SHA-256 isn't the pinned one for https://example.com/LICENSE",
    ]);
  });

  it("a section can hold several texts, all of them checked", async () => {
    const APACHE = "\n   Apache License\n\n   1. Definitions…\n";
    const texts = `${ISC}\n\n${APACHE}`;
    const source: LicenceSource = {
      kind: "pinned",
      urls: ["https://example.com/LICENSE", "https://example.com/APACHE"],
      sha256: sha256(texts),
    };
    const section = formatSection(two, source, texts);
    expect(section).toContain(
      "## Text: https://example.com/LICENSE\n## Text: https://example.com/APACHE\n####",
    );
    const check = (text: string) =>
      noticeProblems(notice([text]), [two], { sources: { two: source }, readPackage });
    expect(await check(section)).toEqual([]);
    expect(await check(formatSection(two, source, ISC))).toEqual([
      "two: the text's SHA-256 isn't the pinned one for https://example.com/LICENSE and https://example.com/APACHE",
    ]);
    expect(await check(section.replace("Definitions", "Definition"))).toHaveLength(1);
  });

  describe("the artists of a set whose licence asks for each one", () => {
    const authors = [
      { name: "Delapouite", url: "http://delapouite.com", icons: 1945 },
      { name: "Skoll", icons: 156 },
      { name: "Viscious Speed", url: "http://v.example", licence: "CC0-1.0", icons: 12 },
    ];
    const credited = { ...two, authors };
    const lines = [
      "##",
      "## The 2,113 icons used here were made by these artists (ISC unless it says so):",
      "##   1,945  Icons made by Delapouite, http://delapouite.com",
      "##     156  Icons made by Skoll",
      "##      12  Icons made by Viscious Speed, http://v.example (CC0-1.0)",
    ];

    it("have a line each in the section's title block, and the licence text stays apart", () => {
      expect(authorLines(credited)).toEqual(lines);
      expect(authorLines(two)).toEqual([]);
      const section = parseNotice(
        notice([formatSection(one, sources.one!, MIT), formatSection(credited, sources.two!, ISC)]),
      ).get("two");
      expect(section).toEqual({ title: "## TWO (two) 1.0.0, ISC", authors: lines, text: ISC });
    });

    it("are added, brought up to date and taken out, and nothing else changes", async () => {
      const added = withAuthorLines(good, [one, credited]);
      const block = `## Text: https://example.com/LICENSE\n${lines.join("\n")}\n####`;
      expect(added).toContain(block);
      expect(added.replace(`\n${lines.join("\n")}`, "").trim()).toBe(good.trim());
      expect(await problems(added, [one, credited])).toEqual([]);

      const fewer = { ...two, authors: [{ ...authors[1]!, icons: 155 }] };
      const updated = withAuthorLines(added, [one, fewer]);
      expect(parseNotice(updated).get("two")!.authors).toEqual(authorLines(fewer));
      expect(updated).not.toContain("Delapouite");
      expect(withAuthorLines(updated, [one, two]).trim()).toBe(good.trim());
      expect(withAuthorLines(added, [one, credited])).toBe(added);
    });

    it("that aren't the index's are a problem", async () => {
      const problem = ["two: the artists' lines aren't the index's (run build-data)"];
      expect(await problems(good, [one, credited])).toEqual(problem);
      const added = withAuthorLines(good, [one, credited]);
      expect(await problems(added)).toEqual(problem);
      expect(await problems(added.replace("156", "157"), [one, credited])).toEqual(problem);
    });
  });

  describe("checkedNotice", () => {
    const dirs: string[] = [];
    afterEach(async () => {
      for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
    });
    const tempDir = async (): Promise<URL> => {
      const dir = await mkdtemp(join(tmpdir(), "icons-notice-"));
      dirs.push(dir);
      return pathToFileURL(`${dir}/`);
    };

    it("stops the build when the file is missing or wrong; gives the text to write", async () => {
      const dir = await tempDir();
      const check = (sets = [one, two]) => checkedNotice(dir, sets, { sources, readPackage });
      await expect(check()).rejects.toThrow(/NOTICE\.txt is missing/);
      await writeFile(new URL(NOTICE_NAME, dir), notice([formatSection(one, sources.one!, MIT)]));
      await expect(check()).rejects.toThrow("NOTICE.txt: two: NOTICE.txt has no section for it");
      await writeFile(new URL(NOTICE_NAME, dir), good);
      expect((await check()).trim()).toBe(good.trim());
      const credited = { ...two, authors: [{ name: "Skoll", icons: 3 }] };
      expect(await check([one, credited])).toBe(withAuthorLines(good, [one, credited]));
    });
  });

  it("the committed file has every shipped set's licence, as its source ships it", async () => {
    const index = JSON.parse(await readFile(new URL("index.json", ICONS_DIR), "utf8")) as IconIndex;
    expect(Object.keys(LICENCE_SOURCES)).toEqual(SETS.map((s) => s.prefix));
    expect(
      await noticeProblems(await readFile(new URL(NOTICE_NAME, ICONS_DIR), "utf8"), index.sets),
    ).toEqual([]);
    // Lucide's licence carries the MIT notice of the Feather icons it grew from.
    const text = await readFile(new URL(NOTICE_NAME, ICONS_DIR), "utf8");
    const sections = parseNotice(text);
    const lucide = sections.get("lucide");
    expect(lucide?.text).toMatch(
      /^ISC License\n\nCopyright \(c\) 2026 Lucide Icons and Contributors/,
    );
    expect(lucide?.text).toContain("Copyright (c) 2013-present Cole Bemis");
    // Apache 2.0 asks for a copy of itself; MDI's own LICENSE only links to it.
    expect(sections.get("mdi")?.text).toMatch(/^Pictogrammers Free License/);
    expect(sections.get("mdi")?.text).toContain("TERMS AND CONDITIONS FOR USE, REPRODUCTION");
    expect(sections.get("mdi")?.text).toMatch(/limitations under the License\.$/);
    // CC BY 3.0 asks for the artists, the licence's address, and that changes are stated.
    expect(sections.get("game-icons")?.text).toContain("- Delapouite, http://delapouite.com");
    const intro = text.slice(0, text.indexOf("####"));
    expect(intro).toContain("Icons made by Delapouite, Lorc");
    expect(intro).toContain("https://creativecommons.org/licenses/by/3.0/");
    expect(intro).toContain("The icons were changed");
    // Each artist by name, in the section's title block (noticeProblems checks every line).
    const artists = index.sets.find((s) => s.prefix === "game-icons")!.authors!;
    expect(artists.length).toBeGreaterThan(30);
    expect(sections.get("game-icons")!.authors).toHaveLength(artists.length + 2);
    expect(sections.get("game-icons")!.authors.join("\n")).toMatch(
      /\d {2}Icons made by Lorc, http:\/\/lorcblog\.blogspot\.com/,
    );
  });
});
