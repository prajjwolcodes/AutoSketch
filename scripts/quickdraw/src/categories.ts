import { readFile } from "node:fs/promises";

/** Category names from `categories.txt` (spec 04 §1), in file order. */
export async function readCategories(): Promise<string[]> {
  const text = await readFile(new URL("../categories.txt", import.meta.url), "utf8");
  return text.split("\n").filter((line) => line !== "");
}

/**
 * Parses an `--only=a,b` value against the known category names. Null when the option wasn't given;
 * throws if it is empty or names an unknown category.
 */
export function parseOnly(value: string | undefined, known: readonly string[]): string[] | null {
  if (value === undefined) return null;
  const names = value
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 0) throw new Error("--only needs at least one category name");
  const unknown = names.filter((name) => !known.includes(name));
  if (unknown.length > 0) throw new Error(`Not in categories.txt: ${unknown.join(", ")}`);
  return names;
}
