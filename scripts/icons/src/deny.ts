// review/deny.json: what the review by eye rejected (docs/specs/08-icon-source.md §8). Written by
// the review page's "Export rejects" button (review.ts) and honoured by every pipeline command.
import { createHash } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { normalizeWord } from "@autosketch/shared";

export type DenyList = {
  version: 1;
  /** Normalized words (spec 04 §3) that get no icon at all. */
  words: string[];
  /** `<set>:<icon>` (the icon's real name, after Iconify aliases): never used for any word. */
  icons: string[];
};

export const DENY_FILE = new URL("../review/deny.json", import.meta.url);

export const ICON_ID = /^[a-z0-9-]+:[a-z0-9-]+$/;

export function emptyDenyList(): DenyList {
  return { version: 1, words: [], icons: [] };
}

/**
 * Checks a parsed deny list and returns it normalized: words normalized, both lists sorted and
 * without duplicates. Throws on anything else, so a bad file or request never half-applies.
 */
export function parseDenyList(value: unknown): DenyList {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("deny list: expected an object");
  }
  const { version, words, icons, ...rest } = value as Record<string, unknown>;
  if (version !== 1) throw new Error("deny list: version must be 1");
  const extra = Object.keys(rest);
  if (extra.length > 0) throw new Error(`deny list: unknown field ${extra.join(", ")}`);
  if (!isStringArray(words)) throw new Error("deny list: words must be a list of strings");
  if (!isStringArray(icons)) throw new Error("deny list: icons must be a list of strings");
  const normalized = words.map((w) => normalizeWord(w));
  const empty = words.find((_, i) => normalized[i] === "");
  if (empty !== undefined) throw new Error(`deny list: ${JSON.stringify(empty)} is not a word`);
  const bad = icons.find((id) => !ICON_ID.test(id));
  if (bad !== undefined) throw new Error(`deny list: ${JSON.stringify(bad)} is not <set>:<icon>`);
  return { version: 1, words: uniqueSorted(normalized), icons: uniqueSorted(icons) };
}

/** The deny list, or an empty one if the file doesn't exist yet. */
export async function readDenyList(file: URL | string = DENY_FILE): Promise<DenyList> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyDenyList();
    throw error;
  }
  return parseDenyList(JSON.parse(text));
}

/** One entry per line, sorted, so a review shows up in `git diff` as the lines it changed. */
export function formatDenyList(list: DenyList): string {
  const block = (items: string[]) =>
    items.length === 0
      ? "[]"
      : `[\n${items.map((i) => `    ${JSON.stringify(i)}`).join(",\n")}\n  ]`;
  return `{\n  "version": 1,\n  "words": ${block(list.words)},\n  "icons": ${block(list.icons)}\n}\n`;
}

/**
 * A short fingerprint of the list's content: the review server's ETag, so a page can only save over
 * the list it loaded (spec 08 §8). Two files with the same entries have the same revision.
 */
export function denyRevision(list: DenyList): string {
  return createHash("sha256").update(formatDenyList(list)).digest("hex").slice(0, 16);
}

/** Writes the file whole or not at all (a temporary file, then a rename). */
export async function writeDenyList(list: DenyList, file: URL | string = DENY_FILE): Promise<void> {
  const target = typeof file === "string" ? file : fileURLToPath(file);
  const temporary = `${target}.tmp`;
  await writeFile(temporary, formatDenyList(list));
  await rename(temporary, target);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function uniqueSorted(items: readonly string[]): string[] {
  return [...new Set(items)].sort();
}
