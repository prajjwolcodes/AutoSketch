// Spec 04 §2 steps 6–7: the files written to apps/api/public/data/.
import { rename, writeFile } from "node:fs/promises";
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
export function dataIndex(categories: readonly string[], generatedAt: Date): DataIndex {
  return {
    version: DATA_VERSION,
    generatedAt: generatedAt.toISOString(),
    categories: categories.map((name) => ({ name, slug: slugify(name) })),
  };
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
