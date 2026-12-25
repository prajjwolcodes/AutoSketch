// The list that a review page writes: what the user rejected, in named groups, one entry a line. The
// icon review's is review/deny.json (deny.ts, spec 08 §8); the colour review of the scene recipes has
// its own (scripts/recipes/src/rejects.ts, spec 11 §9a), and so has the review of rude doodles
// (scripts/quickdraw/src/rejects.ts, spec 04 §2a). Only the user takes an entry off any of them.
import { createHash } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export type ReviewList<Key extends string = string> = { version: 1 } & { [K in Key]: string[] };

export type ListKind<Key extends string = string> = {
  /** For messages: "deny list". */
  name: string;
  /** The groups, in the file's order. */
  keys: readonly Key[];
  /** An entry in its written form. Throws, with what is wrong with it, if it is none of the group's. */
  clean: (key: Key, entry: string) => string;
};

export function emptyList<Key extends string>({ keys }: ListKind<Key>): ReviewList<Key> {
  return listOf(keys, () => []);
}

/**
 * Checks a parsed list and returns it in its written form: every entry clean, each group sorted and
 * without duplicates. Throws on anything else, so a bad file or request never half-applies.
 */
export function parseList<Key extends string>(
  { name, keys, clean }: ListKind<Key>,
  value: unknown,
): ReviewList<Key> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${name}: expected an object`);
  }
  const fields = value as Record<string, unknown>;
  if (fields.version !== 1) throw new Error(`${name}: version must be 1`);
  const extra = Object.keys(fields).filter((f) => f !== "version" && !keys.some((k) => k === f));
  if (extra.length > 0) throw new Error(`${name}: unknown field ${extra.join(", ")}`);
  return listOf(keys, (key) => {
    const entries = fields[key];
    if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === "string")) {
      throw new Error(`${name}: ${key} must be a list of strings`);
    }
    const cleaned = entries.map((entry) => {
      try {
        return clean(key, entry);
      } catch (error) {
        const what = error instanceof Error ? error.message : String(error);
        throw new Error(`${name}: ${what}`, { cause: error });
      }
    });
    return [...new Set(cleaned)].sort();
  });
}

/** The list in the file, or an empty one if there is no file yet. */
export async function readList<Key extends string>(
  kind: ListKind<Key>,
  file: URL | string,
): Promise<ReviewList<Key>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyList(kind);
    throw error;
  }
  return parseList(kind, JSON.parse(text));
}

/** One entry per line, sorted, so a review shows up in `git diff` as the lines it changed. */
export function formatList<Key extends string>(
  { keys }: ListKind<Key>,
  list: ReviewList<Key>,
): string {
  const groups = keys.map((key) => {
    const entries = list[key].map((entry) => `    ${JSON.stringify(entry)}`);
    return `  "${key}": ${entries.length === 0 ? "[]" : `[\n${entries.join(",\n")}\n  ]`}`;
  });
  return `{\n  "version": 1,\n${groups.join(",\n")}\n}\n`;
}

/**
 * A short fingerprint of the list's content: the review server's ETag, so a page can only save over the
 * list it loaded (spec 08 §8). Two files with the same entries have the same revision.
 */
export function listRevision<Key extends string>(
  kind: ListKind<Key>,
  list: ReviewList<Key>,
): string {
  return createHash("sha256").update(formatList(kind, list)).digest("hex").slice(0, 16);
}

/** Writes the file whole or not at all (a temporary file, then a rename). */
export async function writeList<Key extends string>(
  kind: ListKind<Key>,
  list: ReviewList<Key>,
  file: URL | string,
): Promise<void> {
  const target = typeof file === "string" ? file : fileURLToPath(file);
  const temporary = `${target}.tmp`;
  await writeFile(temporary, formatList(kind, list));
  await rename(temporary, target);
}

function listOf<Key extends string>(
  keys: readonly Key[],
  entries: (key: Key) => string[],
): ReviewList<Key> {
  const groups = Object.fromEntries(keys.map((key) => [key, entries(key)]));
  return { version: 1, ...(groups as { [K in Key]: string[] }) };
}
