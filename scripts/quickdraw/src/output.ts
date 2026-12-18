// Spec 04 §2 steps 6–7: the files written to apps/api/public/data/.
import { createHash } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import type { CategoryData, DataIndex } from "@autosketch/shared";
import type { Candidate } from "./scan";

/** Where `build-data` writes by default: apps/api/public/data/. */
export const DATA_DIR = new URL("../../../apps/api/public/data/", import.meta.url);

/** Written into every category file; the API passes it on (spec 04 §4). */
export const ATTRIBUTION = "Quick, Draw! by Google Creative Lab, CC BY 4.0";

/** `DataIndex.version`: bump when the shape of the data files changes. */
export const DATA_VERSION = 1;

/** Spec 04 §2 step 6: lowercase, spaces → "-" ("The Eiffel Tower" → "the-eiffel-tower"). */
export function slugify(category: string): string {
  return category.toLowerCase().replaceAll(" ", "-");
}

export function categoryData(category: string, chosen: readonly Candidate[]): CategoryData {
  return {
    category,
    attribution: ATTRIBUTION,
    drawings: chosen.map(({ id, drawing }) => ({ id, strokes: drawing })),
  };
}

/** Spec 04 §2 step 7, listing `categories` in the order given. */
export function dataIndex(
  categories: readonly string[],
  dataHash: string,
  generatedAt: Date,
): DataIndex {
  return {
    version: DATA_VERSION,
    dataHash,
    generatedAt: generatedAt.toISOString(),
    categories: categories.map((name) => ({ name, slug: slugify(name) })),
  };
}

/**
 * `DataIndex.dataHash`: SHA-256 of the category files' bytes, concatenated in the order given,
 * as its first 16 hex characters.
 */
export async function computeDataHash(outDir: URL, categories: readonly string[]): Promise<string> {
  const hash = createHash("sha256");
  for (const category of categories) {
    hash.update(await readFile(new URL(`${slugify(category)}.json`, outDir)));
  }
  return hash.digest("hex").slice(0, 16);
}

export type IndexWrite = { index: DataIndex; rewritten: boolean };

/**
 * Writes index.json for `categories` (which must all have a data file), unless the existing
 * index.json already has the current `version` and the same `dataHash`: then it is left as it is,
 * so `generatedAt` keeps saying when the data last changed.
 */
export async function writeIndex(
  outDir: URL,
  categories: readonly string[],
  now: Date,
): Promise<IndexWrite> {
  const file = new URL("index.json", outDir);
  const dataHash = await computeDataHash(outDir, categories);
  const existing = await readIndex(file);
  if (existing?.version === DATA_VERSION && existing.dataHash === dataHash) {
    return { index: existing, rewritten: false };
  }
  const index = dataIndex(categories, dataHash, now);
  await writeJsonAtomic(file, index);
  return { index, rewritten: true };
}

/** The existing index.json, or null if it is missing or unreadable (then it gets rewritten). */
async function readIndex(file: URL): Promise<DataIndex | null> {
  try {
    const value: unknown = JSON.parse(await readFile(file, "utf8"));
    return typeof value === "object" && value !== null ? (value as DataIndex) : null;
  } catch {
    return null;
  }
}

/**
 * Writes compact JSON (plus a final newline) to a temporary file, then renames it into place, so an
 * interrupted build never leaves a half-written file that a resumed build would skip as done.
 */
export async function writeJsonAtomic(file: URL, value: unknown): Promise<number> {
  const text = `${JSON.stringify(value)}\n`;
  const temp = new URL(`${file.href}.${process.pid}.tmp`);
  await writeFile(temp, text);
  await rename(temp, file);
  return Buffer.byteLength(text);
}
