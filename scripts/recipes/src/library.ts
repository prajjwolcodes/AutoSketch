// The library a recipe may use (docs/specs/11-scene-recipes.md §2): exactly what the API draws a
// word with, by the API's own resolver (packages/shared), the user's rejects included.
import { readFileSync } from "node:fs";
import {
  normalizeWord,
  resolveCategory,
  resolveWord,
  wordDataFrom,
  wordIcons,
  type AliasFile,
  type CategoryData,
  type DataIndex,
  type IconBucket,
  type IconIndex,
  type LibraryDrawing,
  type WordData,
  type WordMatch,
} from "@autosketch/shared";

const API = new URL("../../../apps/api/", import.meta.url);

export type Library = {
  /** A word's drawings in the API's order; empty if it has none, or was rejected in review. */
  drawingsOf: (word: string) => readonly LibraryDrawing[];
  isLibraryWord: (word: string) => boolean;
  /** The Quick, Draw! category whose doodles draw the word; null if icons do, or nothing. */
  quickdrawOf: (word: string) => string | null;
  /**
   * Whether the word is drawn with a picture of something else: an alias gave it ("starfish" a star), or
   * the last word of a phrase ("crab cake" a cake).
   */
  borrows: (word: string) => boolean;
};

export function loadLibrary(): Library {
  const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, API), "utf8")) as T;
  const index = read<DataIndex>("public/data/index.json");
  const aliases = read<AliasFile>("data/aliases.json");
  const icons = read<IconIndex>("public/data/icons/index.json");
  const data = wordDataFrom({ index, aliases, icons });
  const slugs = new Map(index.categories.map(({ name, slug }) => [name, slug]));
  const buckets = new Map<string, IconBucket>();
  const doodles = new Map<string, CategoryData["drawings"]>();
  type Answer = {
    drawings: readonly LibraryDrawing[];
    quickdraw: string | null;
    borrows: boolean;
  };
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
  /** Read once: all words of a category share its drawings, and what is worked out about each. */
  const doodlesOf = (category: string) => {
    let drawings = doodles.get(category);
    if (drawings === undefined) {
      const slug = slugs.get(category);
      if (slug === undefined) throw new Error(`no data file for "${category}"`);
      ({ drawings } = read<CategoryData>(`public/data/${slug}.json`));
      doodles.set(category, drawings);
    }
    return drawings;
  };
  const load = (word: string): Answer => {
    const match = resolveWord(word, data);
    if (match === null) return { drawings: [], quickdraw: null, borrows: false };
    const borrows = isBorrowed(word, match, data);
    if (match.source === "quickdraw") {
      return { drawings: doodlesOf(match.category), quickdraw: match.category, borrows };
    }
    const lists = match.keys.map((key) => bucketOf(key).icons[key] ?? []);
    const icons = wordIcons(lists).map(({ set, icon, strokes }) => ({
      id: `${set}:${icon}`,
      strokes,
    }));
    return { drawings: icons, quickdraw: null, borrows };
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
    borrows: (word) => answerFor(word).borrows,
  };
}

/** A match that the word's own name, its singular or its plural doesn't give. */
function isBorrowed(word: string, match: WordMatch, { categories, aliases }: WordData): boolean {
  if (match.source === "icons") return match.via === "icon-alias";
  if (match.via !== "plural") return match.via === "alias" || match.via === "partial";
  // The plural of a category, or that of an alias.
  const own = resolveCategory(word, categories, { aliases: {}, deny: aliases.deny });
  return own?.via !== "plural";
}
