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
  /** The Quick, Draw! category whose doodles draw the word; null if icons do, or nothing. */
  quickdrawOf: (word: string) => string | null;
};

export function loadLibrary(): Library {
  const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, API), "utf8")) as T;
  const index = read<DataIndex>("public/data/index.json");
  const aliases = read<AliasFile>("data/aliases.json");
  const icons = read<IconIndex>("public/data/icons/index.json");
  const data = wordDataFrom({ index, aliases, icons });
  const slugs = new Map(index.categories.map(({ name, slug }) => [name, slug]));
  const buckets = new Map<string, IconBucket>();
  type Answer = { drawings: readonly LibraryDrawing[]; quickdraw: string | null };
  const known = new Map<string, Answer>();

  const bucketOf = (key: string) => {
    const name = key.charAt(0);
    let bucket = buckets.get(name);
    if (bucket === undefined) {
      bucket = read<IconBucket>(`public/data/icons/${name}.json`);
      buckets.set(name, bucket);
    }
    return bucket;
  };
  const load = (word: string): Answer => {
    const match = resolveWord(word, data);
    if (match === null) return { drawings: [], quickdraw: null };
    if (match.source === "quickdraw") {
      const slug = slugs.get(match.category);
      if (slug === undefined) throw new Error(`no data file for "${match.category}"`);
      const { drawings } = read<CategoryData>(`public/data/${slug}.json`);
      return { drawings, quickdraw: match.category };
    }
    const lists = match.keys.map((key) => bucketOf(key).icons[key] ?? []);
    const icons = wordIcons(lists).map(({ set, icon, strokes }) => ({
      id: `${set}:${icon}`,
      strokes,
    }));
    return { drawings: icons, quickdraw: null };
  };
  const answerFor = (word: string) => {
    const key = normalizeWord(word);
    let answer = known.get(key);
    if (answer === undefined) known.set(key, (answer = load(word)));
    return answer;
  };
  return {
    drawingsOf: (word) => answerFor(word).drawings,
    isLibraryWord: (word) => answerFor(word).drawings.length > 0,
    quickdrawOf: (word) => answerFor(word).quickdraw,
  };
}
