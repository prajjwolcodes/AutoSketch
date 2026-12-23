// apps/api/public/data/icons/NOTICE.txt (docs/specs/08-icon-source.md §6): each shipped set's
// licence text, as its project ships it. The served drawings are traced from the icons, so the
// licences' notices go with them. The file is written by hand, from the sources below, and
// build-data refuses to run unless every shipped set has its section with exactly that text.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { IconSetInfo } from "@autosketch/shared";
import { installedPackage, LUCIDE_SOURCE } from "./upstream";

export const NOTICE_NAME = "NOTICE.txt";

/** Where a set's licence text comes from, and how build-data checks the NOTICE's copy of it. */
export type LicenceSource =
  /** The LICENSE file an installed package ships: the copy must equal it. */
  | { kind: "package"; package: string }
  /** A file at a pinned commit, not installed: the copy must have this SHA-256. */
  | { kind: "pinned"; url: string; sha256: string };

/** Per shipped set. Every shipped set must have one (spec 08 §6). */
export const LICENCE_SOURCES: Readonly<Record<string, LicenceSource>> = {
  tabler: { kind: "package", package: "@tabler/icons" },
  lucide: {
    kind: "pinned",
    // No npm package ships Lucide's LICENSE with its icon metadata; the repository does, at the
    // release the Iconify package was built from (§2). It also holds the MIT notice of the
    // Feather icons Lucide grew from.
    url: `https://github.com/lucide-icons/lucide/blob/${LUCIDE_SOURCE.commit}/LICENSE`,
    sha256: "ee35498e6684b30c9efaae009415884772f4450b3f6a3ae49103cd550a2c8ceb", // of normalizeText(text)
  },
  ph: { kind: "package", package: "@phosphor-icons/core" },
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

/** Where the NOTICE says a section's text came from. */
export function sourceLine(source: LicenceSource, version?: string): string {
  return source.kind === "package"
    ? `## Text: LICENSE in ${source.package}@${version ?? "?"}`
    : `## Text: ${source.url}`;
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
    sourceLine(source, version),
    RULE,
    "",
    normalizeText(text),
    "",
  ].join("\n");
}

/** The NOTICE's sections by prefix: the text between a section's title block and the next. */
export function parseNotice(notice: string): Map<string, { title: string; text: string }> {
  const lines = normalizeText(notice).split("\n");
  const sections = new Map<string, { title: string; text: string }>();
  for (let i = 0; i < lines.length; i++) {
    const match = /^## .+ \(([a-z0-9-]+)\) \S+, \S+$/.exec(lines[i] ?? "");
    if (match === null || lines[i - 1] !== RULE) continue;
    let start = i + 1;
    while (start < lines.length && lines[start] !== RULE) start++;
    let end = start + 1;
    while (end < lines.length && lines[end] !== RULE) end++;
    sections.set(match[1]!, {
      title: lines[i]!,
      text: lines
        .slice(start + 1, end)
        .join("\n")
        .trim(),
    });
  }
  return sections;
}

/** The licence text a package ships, and the package's version. */
export async function packageLicence(name: string): Promise<{ text: string; version: string }> {
  const { dir, version } = installedPackage(name);
  return { text: await readFile(join(dir, "LICENSE"), "utf8"), version };
}

/**
 * What is wrong with the NOTICE for these sets, or an empty list: a set with no source here or no
 * section there, a section whose title doesn't match the set, or a text that isn't its source's.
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
    if (source.kind === "package") {
      const { text } = await readPackage(source.package);
      if (normalizeText(text) !== section.text) {
        problems.push(`${set.prefix}: the text isn't ${source.package}'s LICENSE`);
      }
    } else if (sha256(section.text) !== source.sha256) {
      problems.push(`${set.prefix}: the text's SHA-256 isn't the pinned one for ${source.url}`);
    }
  }
  return problems;
}

/**
 * Stops the build unless `dir`'s NOTICE.txt has every set's section with its source's text
 * (spec 08 §6): a set can't ship without its licence.
 */
export async function assertNotice(
  dir: URL,
  sets: readonly IconSetInfo[],
  options?: Parameters<typeof noticeProblems>[2],
): Promise<void> {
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
  const problems = await noticeProblems(notice, sets, options);
  if (problems.length > 0) throw new Error(`${NOTICE_NAME}: ${problems.join("; ")}`);
}
