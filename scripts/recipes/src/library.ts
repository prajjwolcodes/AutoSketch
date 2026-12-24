// The library a recipe may use (docs/specs/11-scene-recipes.md §2): exactly what the API draws a
// word with, by the API's own resolver (packages/shared), the user's rejects included.
import { readFileSync } from "node:fs";
import {
  normalizeWord,
  resolveWord,
  wordDataFrom,
  wordIcons,
  type AliasFile,
  type CategoryData,
  type DataIndex,
  type IconBucket,
  type IconIndex,
  type LibraryDrawing,
} from "@autosketch/shared";

const API = new URL("../../../apps/api/", import.meta.url);

export type Library = {
  /** A word's drawings in the API's order; empty if it has none, or was rejected in review. */
  drawingsOf: (word: string) => readonly LibraryDrawing[];
  isLibraryWord: (word: string) => boolean;
};

export function loadLibrary(): Library {
  const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, API), "utf8")) as T;
  const index = read<DataIndex>("public/data/index.json");
  const aliases = read<AliasFile>("data/aliases.json");
  const icons = read<IconIndex>("public/data/icons/index.json");
  const data = wordDataFrom({ index, aliases, icons });
  const slugs = new Map(index.categories.map(({ name, slug }) => [name, slug]));
  const buckets = new Map<string, IconBucket>();
  const known = new Map<string, readonly LibraryDrawing[]>();

  const bucketOf = (key: string) => {
    const name = key.charAt(0);
    let bucket = buckets.get(name);
    if (bucket === undefined) {
      bucket = read<IconBucket>(`public/data/icons/${name}.json`);
      buckets.set(name, bucket);
    }
    return bucket;
  };
  const load = (word: string): readonly LibraryDrawing[] => {
    const match = resolveWord(word, data);
    if (match === null) return [];
    if (match.source === "quickdraw") {
      const slug = slugs.get(match.category);
      if (slug === undefined) throw new Error(`no data file for "${match.category}"`);
      return read<CategoryData>(`public/data/${slug}.json`).drawings;
    }
    const lists = match.keys.map((key) => bucketOf(key).icons[key] ?? []);
    return wordIcons(lists).map(({ set, icon, strokes }) => ({ id: `${set}:${icon}`, strokes }));
  };
  const drawingsOf = (word: string) => {
    const key = normalizeWord(word);
    let drawings = known.get(key);
    if (drawings === undefined) known.set(key, (drawings = load(word)));
    return drawings;
  };
  return { drawingsOf, isLibraryWord: (word) => drawingsOf(word).length > 0 };
}
