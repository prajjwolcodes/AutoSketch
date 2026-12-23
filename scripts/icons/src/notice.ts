// apps/api/public/data/icons/NOTICE.txt (docs/specs/08-icon-source.md §6): each shipped set's
// licence text, as its project ships it. The served drawings are traced from the icons, so the
// licences' notices go with them. The file is written by hand, from the sources below, and
// build-data refuses to run unless every shipped set has its section with exactly that text. A
// section can hold several texts, one after another (Material Design Icons: its LICENSE, and the
// Apache License 2.0 it names, which asks to go with copies). Only the artists' lines, where a
// licence asks for each one's name, are build-data's own (`withAuthorLines`).
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { IconSetInfo } from "@autosketch/shared";
import { GAME_ICONS_COMMIT } from "./authors";
import { installedPackage, LUCIDE_SOURCE } from "./upstream";

export const NOTICE_NAME = "NOTICE.txt";

/** Where a set's licence text comes from, and how build-data checks the NOTICE's copy of it. */
export type LicenceSource =
  /** The LICENSE file an installed package ships: the copy must equal it. */
  | { kind: "package"; package: string }
  /**
   * Files at pinned addresses, not installed: the copies, in this order with an empty line between
   * two, must have this SHA-256 (`sha256`).
   */
  | { kind: "pinned"; urls: readonly string[]; sha256: string };

/** Per shipped set. Every shipped set must have one (spec 08 §6). */
export const LICENCE_SOURCES: Readonly<Record<string, LicenceSource>> = {
  tabler: { kind: "package", package: "@tabler/icons" },
  lucide: {
    kind: "pinned",
    // No npm package ships Lucide's LICENSE with its icon metadata; the repository does, at the
    // release the Iconify package was built from (§2). It also holds the MIT notice of the
    // Feather icons Lucide grew from.
    urls: [`https://github.com/lucide-icons/lucide/blob/${LUCIDE_SOURCE.commit}/LICENSE`],
    sha256: "ee35498e6684b30c9efaae009415884772f4450b3f6a3ae49103cd550a2c8ceb", // of normalizeText(text)
  },
  ph: { kind: "package", package: "@phosphor-icons/core" },
  "fluent-emoji-high-contrast": {
    kind: "pinned",
    urls: [
      "https://github.com/microsoft/fluentui-emoji/blob/1ffb34c752ecf5d402f04cfb4b392c77f57c54bc/LICENSE",
    ],
    sha256: "ff82c90f84945c60601e96b43246009b9bc589f3ebe1cd8a0fd39a3520d8c310",
  },
  mdi: {
    kind: "pinned",
    urls: [
      "https://github.com/Templarian/MaterialDesign/blob/2424e748e0cc63ab7b9c095a099b9fe239b737c0/LICENSE",
      "https://www.apache.org/licenses/LICENSE-2.0.txt",
    ],
    sha256: "030db21a9896e542fa51b50fa1f82685fc6029ebaa4b9d297e7996f863b1b4ae",
  },
  "game-icons": {
    kind: "pinned",
    urls: [`https://github.com/game-icons/icons/blob/${GAME_ICONS_COMMIT}/license.txt`],
    sha256: "df64950161cfbb4a4b39be1eb7c2ed99c9d9b856515adb2e792b2413a8a39b8a",
  },
};

const RULE = "#".repeat(80);

/** A section's first line: `## <name> (<prefix>) <version>, <licence>`. */
export function sectionTitle(set: IconSetInfo): string {
  return `## ${set.name} (${set.prefix}) ${set.version}, ${set.licence}`;
}

/** Line endings made LF and the ends trimmed, so a copy compares equal to its source. */
export function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

export function sha256(text: string): string {
  return createHash("sha256").update(normalizeText(text)).digest("hex");
}

/** Where the NOTICE says a section's text came from, a line per file. */
export function sourceLines(source: LicenceSource, version?: string): string[] {
  return source.kind === "package"
    ? [`## Text: LICENSE in ${source.package}@${version ?? "?"}`]
    : source.urls.map((url) => `## Text: ${url}`);
}

/** Before the artists' lines in a section's title block. */
const AUTHORS_START = "##";

/** A set's artists in its title block, if it has any: a line each, with how many icons we use. */
export function authorLines({ authors = [], licence }: IconSetInfo): string[] {
  if (authors.length === 0) return [];
  const total = authors.reduce((sum, { icons }) => sum + icons, 0);
  return [
    AUTHORS_START,
    `## The ${number(total)} icons used here were made by these artists (${licence} unless it says so):`,
    ...authors.map(
      (a) =>
        `##   ${number(a.icons).padStart(number(authors[0]!.icons).length)}  Icons made by ${a.name}` +
        `${a.url === undefined ? "" : `, ${a.url}`}${a.licence === undefined ? "" : ` (${a.licence})`}`,
    ),
  ];
}

function number(value: number): string {
  return value.toLocaleString("en-US");
}

/** One section: the title block, then the licence text. */
export function formatSection(
  set: IconSetInfo,
  source: LicenceSource,
  text: string,
  version?: string,
): string {
  return [
    RULE,
    sectionTitle(set),
    `## ${set.licenceUrl}`,
    ...sourceLines(source, version),
    ...authorLines(set),
    RULE,
    "",
    normalizeText(text),
    "",
  ].join("\n");
}

export type NoticeSection = {
  title: string;
  /** The artists' lines, as `authorLines` makes them. */
  authors: string[];
  text: string;
};

/** The NOTICE's sections by prefix: the text between a section's title block and the next. */
export function parseNotice(notice: string): Map<string, NoticeSection> {
  const lines = normalizeText(notice).split("\n");
  const sections = new Map<string, NoticeSection>();
  for (let i = 0; i < lines.length; i++) {
    const match = /^## .+ \(([a-z0-9-]+)\) \S+, \S+$/.exec(lines[i] ?? "");
    if (match === null || lines[i - 1] !== RULE) continue;
    let start = i + 1;
    while (start < lines.length && lines[start] !== RULE) start++;
    let end = start + 1;
    while (end < lines.length && lines[end] !== RULE) end++;
    const block = lines.slice(i, start);
    const authors = block.indexOf(AUTHORS_START);
    sections.set(match[1]!, {
      title: lines[i]!,
      authors: authors === -1 ? [] : block.slice(authors),
      text: lines
        .slice(start + 1, end)
        .join("\n")
        .trim(),
    });
  }
  return sections;
}

/** The NOTICE with each section's artists' lines as these sets have them; the rest unchanged. */
export function withAuthorLines(notice: string, sets: readonly IconSetInfo[]): string {
  let text = normalizeText(notice);
  for (const set of sets) {
    const section = parseNotice(text).get(set.prefix);
    if (section === undefined) continue;
    const at = text.indexOf(`${RULE}\n${section.title}\n`) + RULE.length + 1;
    const end = text.indexOf(`\n${RULE}`, at);
    const old = section.authors.length === 0 ? "" : `\n${section.authors.join("\n")}`;
    const lines = authorLines(set).map((line) => `\n${line}`);
    text = text.slice(0, end - old.length) + lines.join("") + text.slice(end);
  }
  return `${text}\n`;
}

/** The licence text a package ships, and the package's version. */
export async function packageLicence(name: string): Promise<{ text: string; version: string }> {
  const { dir, version } = installedPackage(name);
  return { text: await readFile(join(dir, "LICENSE"), "utf8"), version };
}

/**
 * What is wrong with the NOTICE for these sets, or an empty list: a set with no source here or no
 * section there, a section whose title or artists don't match the set, or a text that isn't its
 * source's.
 */
export async function noticeProblems(
  notice: string,
  sets: readonly IconSetInfo[],
  {
    sources = LICENCE_SOURCES,
    readPackage = packageLicence,
  }: {
    sources?: Readonly<Record<string, LicenceSource>>;
    readPackage?: (name: string) => Promise<{ text: string }>;
  } = {},
): Promise<string[]> {
  const sections = parseNotice(notice);
  const problems: string[] = [];
  for (const set of sets) {
    const source = sources[set.prefix];
    const section = sections.get(set.prefix);
    if (source === undefined) {
      problems.push(`${set.prefix}: no licence source in src/notice.ts`);
      continue;
    }
    if (section === undefined) {
      problems.push(`${set.prefix}: ${NOTICE_NAME} has no section for it`);
      continue;
    }
    if (section.title !== sectionTitle(set)) {
      problems.push(
        `${set.prefix}: section title "${section.title}", expected "${sectionTitle(set)}"`,
      );
    }
    if (section.authors.join("\n") !== authorLines(set).join("\n")) {
      problems.push(`${set.prefix}: the artists' lines aren't the index's (run build-data)`);
    }
    if (source.kind === "package") {
      const { text } = await readPackage(source.package);
      if (normalizeText(text) !== section.text) {
        problems.push(`${set.prefix}: the text isn't ${source.package}'s LICENSE`);
      }
    } else if (sha256(section.text) !== source.sha256) {
      problems.push(
        `${set.prefix}: the text's SHA-256 isn't the pinned one for ${source.urls.join(" and ")}`,
      );
    }
  }
  return problems;
}

/**
 * `dir`'s NOTICE.txt with the artists' lines brought up to date, for build-data to write. Stops the
 * build unless it has every set's section with its source's text (spec 08 §6): a set can't ship
 * without its licence.
 */
export async function checkedNotice(
  dir: URL,
  sets: readonly IconSetInfo[],
  options?: Parameters<typeof noticeProblems>[2],
): Promise<string> {
  const file = new URL(NOTICE_NAME, dir);
  let notice: string;
  try {
    notice = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`${fileURLToPath(file)} is missing: add each set's licence (spec 08 §6)`, {
        cause: error,
      });
    }
    throw error;
  }
  const updated = withAuthorLines(notice, sets);
  const problems = await noticeProblems(updated, sets, options);
  if (problems.length > 0) throw new Error(`${NOTICE_NAME}: ${problems.join("; ")}`);
  return updated;
}
