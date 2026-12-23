// What GET /api/v1/drawing serves (docs/specs/04-backend-api.md §4): the category list and alias
// table, bundled at build time, and each category's drawings, read from public/data/ on first use
// and then cached for the life of the server instance.
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AliasTable, CategoryData, DataIndex, QDDrawing } from "@autosketch/shared";
import aliasesJson from "../data/aliases.json";
import indexJson from "../public/data/index.json";

export const index: DataIndex = indexJson;
export const aliases: AliasTable = aliasesJson;
export const categories: readonly string[] = index.categories.map((c) => c.name);
const slugs = new Map(index.categories.map((c) => [c.name, c.slug]));

/** Longest accepted `word`, in Unicode characters. */
export const MAX_WORD_LENGTH = 64;

/**
 * skribbl.io joins a Combination-mode word's two parts with this (spec 02 §2; the extension's copy is
 * `COMBINATION_JOINER` in its `skribbl/selectors.ts`). A `word` containing it never matches (spec 04
 * §3, spec 07 §6): v1.1 sends each part on its own, and a v1.0 copy sending the joined word would
 * otherwise get a wrong drawing ("eye+baseball bat" → bat).
 */
export const COMBINATION_JOINER = "+";

/**
 * public/data/, relative to the app's directory (the working directory of `next dev`/`next start`
 * and of the Vercel function). next.config.ts's outputFileTracingIncludes ships it with the route.
 */
const DATA_DIR = path.join(process.cwd(), "public", "data");

const cache = new Map<string, Promise<CategoryData>>();

/** A category's data file, read once per server instance (the same promise is shared). */
export function loadCategory(category: string): Promise<CategoryData> {
  const slug = slugs.get(category);
  if (slug === undefined) return Promise.reject(new Error(`Unknown category: ${category}`));
  let data = cache.get(slug);
  if (data === undefined) {
    data = readFile(path.join(DATA_DIR, `${slug}.json`), "utf8").then(
      (text) => JSON.parse(text) as CategoryData,
    );
    // A failed read isn't cached, so the next request tries again.
    data.catch(() => cache.delete(slug));
    cache.set(slug, data);
  }
  return data;
}

/** One of the category's drawings, chosen uniformly at random, in the API's drawing shape. */
export function pickDrawing(data: CategoryData, random: () => number = Math.random): QDDrawing {
  const drawing = data.drawings[Math.floor(random() * data.drawings.length)];
  if (drawing === undefined) throw new Error(`No drawings for ${data.category}`);
  return toApiDrawing(drawing);
}

/** Every drawing of the category, in the file's order, in the API's drawing shape. */
export function allDrawings(data: CategoryData): QDDrawing[] {
  return data.drawings.map(toApiDrawing);
}

function toApiDrawing(drawing: CategoryData["drawings"][number]): QDDrawing {
  return { id: drawing.id, strokes: drawing.strokes, width: 256, height: 256 };
}
