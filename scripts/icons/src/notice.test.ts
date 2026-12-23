import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { IconIndex, IconSetInfo } from "@autosketch/shared";
import { afterEach, describe, expect, it } from "vitest";
import { ICONS_DIR } from "./build";
import {
  assertNotice,
  formatSection,
  LICENCE_SOURCES,
  NOTICE_NAME,
  noticeProblems,
  parseNotice,
  sha256,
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
  two: { kind: "pinned", url: "https://example.com/LICENSE", sha256: sha256(ISC) },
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
    expect(sections.get("one")).toEqual({ title: "## ONE (one) 1.0.0, MIT", text: MIT });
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

  describe("assertNotice", () => {
    const dirs: string[] = [];
    afterEach(async () => {
      for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
    });
    const tempDir = async (): Promise<URL> => {
      const dir = await mkdtemp(join(tmpdir(), "icons-notice-"));
      dirs.push(dir);
      return pathToFileURL(`${dir}/`);
    };

    it("stops the build when the file is missing or wrong, and passes it when right", async () => {
      const dir = await tempDir();
      await expect(assertNotice(dir, [one, two], { sources, readPackage })).rejects.toThrow(
        /NOTICE\.txt is missing/,
      );
      await writeFile(new URL(NOTICE_NAME, dir), notice([formatSection(one, sources.one!, MIT)]));
      await expect(assertNotice(dir, [one, two], { sources, readPackage })).rejects.toThrow(
        "NOTICE.txt: two: NOTICE.txt has no section for it",
      );
      await writeFile(new URL(NOTICE_NAME, dir), good);
      await expect(
        assertNotice(dir, [one, two], { sources, readPackage }),
      ).resolves.toBeUndefined();
    });
  });

  it("the committed file has every shipped set's licence, as its source ships it", async () => {
    const index = JSON.parse(await readFile(new URL("index.json", ICONS_DIR), "utf8")) as IconIndex;
    expect(Object.keys(LICENCE_SOURCES)).toEqual(SETS.map((s) => s.prefix));
    expect(
      await noticeProblems(await readFile(new URL(NOTICE_NAME, ICONS_DIR), "utf8"), index.sets),
    ).toEqual([]);
    // Lucide's licence carries the MIT notice of the Feather icons it grew from.
    const lucide = parseNotice(await readFile(new URL(NOTICE_NAME, ICONS_DIR), "utf8")).get(
      "lucide",
    );
    expect(lucide?.text).toMatch(
      /^ISC License\n\nCopyright \(c\) 2026 Lucide Icons and Contributors/,
    );
    expect(lucide?.text).toContain("Copyright (c) 2013-present Cole Bemis");
  });
});
