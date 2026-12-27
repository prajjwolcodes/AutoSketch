// The files that the API serves scenes from (docs/specs/11-scene-recipes.md §11): every word's recipes,
// in one file per first letter as for the icons, and what the recipes put around their subjects.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  normalizeWord,
  type DataIndex,
  type LibraryDrawing,
  type Look,
  type Recipe,
  type SceneBucket,
  type SceneIndex,
  type SceneParts,
  type WordRecipes,
} from "@autosketch/shared";
import type { Library } from "./library";
import { makeRecipes } from "./make-recipes";
import { readParts, readRecipes, sortRecipes, type Dropped } from "./read";
import { readTables, type Tables } from "./tables";

const DATA = new URL("../../../apps/api/public/data/", import.meta.url);
/** Where `build-data` writes. */
export const SCENES_DIR = new URL("scenes/", DATA);
/** `SceneIndex.version`: bump when the shape of the files changes. */
export const SCENE_DATA_VERSION = 1;
/** Every word's first character is one of these, and names its file. */
const BUCKET = /^[a-z0-9]$/;

export type SceneData = {
  /** By file name without ".json", sorted. */
  buckets: [string, SceneBucket][];
  parts: SceneParts;
  words: number;
};

/**
 * The words to make recipes for: those of the tables and of the recipes by hand, and every Quick, Draw!
 * category by its own name, for words that aren't in our list but are drawn with its doodles.
 */
export function sceneWords(tables: Tables, byHand: readonly Recipe[], library: Library): string[] {
  const index = JSON.parse(readFileSync(new URL("index.json", DATA), "utf8")) as DataIndex;
  const own = index.categories
    .filter(({ name }) => library.quickdrawOf(name) === name)
    .map(({ name }) => normalizeWord(name));
  const words = [...Object.values(tables.words).flat(), ...byHand.map(({ word }) => word), ...own];
  return [...new Set(words)].sort();
}

/**
 * What the committed tables, rejects and drawings give. Every recipe passes the check (§2) or is dropped.
 * Takes about 20 s.
 */
export async function currentSceneData(
  library: Library,
): Promise<{ data: SceneData; byHand: Recipe[]; dropped: Dropped[] }> {
  const tables = readTables(library);
  const { recipes: byHand, dropped } = readRecipes(library);
  const words = sceneWords(tables, byHand, library);
  const made = await makeRecipes(words, tables, library);
  const byRule = new Map(
    words.map((word) => {
      const sorted = sortRecipes(made.get(word) ?? [], library);
      dropped.push(...sorted.dropped);
      return [word, sorted.recipes] as const;
    }),
  );
  return { data: sceneData(byHand, byRule, readParts(library), library), byHand, dropped };
}

/** `byRule` as `makeRecipes` gives it; `book` is the parts book. */
export function sceneData(
  byHand: readonly Recipe[],
  byRule: ReadonlyMap<string, readonly Recipe[]>,
  book: Readonly<Record<string, Look>>,
  library: Library,
): SceneData {
  const words = new Map<string, WordRecipes>();
  const add = (kind: keyof WordRecipes, word: string, recipes: readonly Recipe[]) => {
    if (recipes.length === 0) return;
    words.set(word, { ...words.get(word), [kind]: recipes });
  };
  for (const recipe of byHand) add("byHand", recipe.word, [recipe]);
  for (const [word, recipes] of byRule) add("byRule", word, recipes);

  const buckets = new Map<string, SceneBucket>();
  for (const word of [...words.keys()].sort()) {
    const name = word.charAt(0);
    if (!BUCKET.test(name)) throw new Error(`"${word}": no file for its first letter`);
    // The API looks up the recipes of words that it can draw (spec 11 §11).
    if (!library.isLibraryWord(word)) throw new Error(`"${word}" has a recipe, but no drawing`);
    const bucket = buckets.get(name) ?? { words: {} };
    bucket.words[word] = words.get(word) ?? {};
    buckets.set(name, bucket);
  }
  const all = [...words.values()].flatMap(({ byHand = [], byRule = [] }) => [...byHand, ...byRule]);
  return {
    buckets: [...buckets].sort(([a], [b]) => (a < b ? -1 : 1)),
    parts: partsOf(all, book, library),
    words: words.size,
  };
}

/** The drawings that the recipes use besides their word's own, and how the parts book colours them. */
function partsOf(
  recipes: readonly Recipe[],
  book: Readonly<Record<string, Look>>,
  library: Library,
): SceneParts {
  /** Word → the ids that are used; null for a part that says nothing about it: any of the word's. */
  const used = new Map<string, Set<string> | null>();
  const use = (word: string, ids: readonly string[] | undefined) => {
    const known = used.get(word);
    if (known === null) return;
    used.set(word, ids === undefined ? null : new Set([...(known ?? []), ...ids]));
  };
  for (const { word, subject, drawings = [], props = [], details = [] } of recipes) {
    const own = new Set(library.drawingsOf(word).map(({ id }) => id));
    if (subject !== undefined && !drawings.some((id) => own.has(id))) use(subject, drawings);
    for (const part of [...props, ...details]) {
      if (part.word !== undefined) use(part.word, part.drawings ?? book[part.word]?.drawings);
    }
  }
  const looks: SceneParts["looks"] = {};
  const drawings: Record<string, LibraryDrawing[]> = {};
  for (const [word, ids] of [...used].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const look = book[word];
    if (look !== undefined) looks[word] = look;
    drawings[word] = library
      .drawingsOf(word)
      .filter(({ id }) => ids === null || ids.has(id))
      .map(({ id, strokes }) => ({ id, strokes }));
  }
  return { looks, drawings };
}

const jsonText = (value: unknown) => `${JSON.stringify(value)}\n`;

/** The files' names and contents, index.json aside: what `dataHash` is made of. */
export const sceneFiles = ({ buckets, parts }: Pick<SceneData, "buckets" | "parts">) => [
  ...buckets.map(([name, bucket]) => [`${name}.json`, jsonText(bucket)] as const),
  ["parts.json", jsonText(parts)] as const,
];

/** Writes the files, and takes away those of letters that have no word any more. */
export function writeSceneData(
  dir: URL,
  data: SceneData,
  now: Date,
): { index: SceneIndex; rewritten: boolean; bytes: number } {
  mkdirSync(dir, { recursive: true });
  const files = sceneFiles(data);
  const hash = createHash("sha256");
  let bytes = 0;
  for (const [name, text] of files) {
    writeAtomic(new URL(name, dir), text);
    hash.update(text);
    bytes += Buffer.byteLength(text);
  }
  for (const name of readdirSync(dir)) {
    if (/^.\.json$/.test(name) && !files.some(([file]) => file === name))
      rmSync(new URL(name, dir));
  }
  const file = new URL("index.json", dir);
  const dataHash = hash.digest("hex").slice(0, 16);
  const index: SceneIndex = {
    version: SCENE_DATA_VERSION,
    dataHash,
    generatedAt: now.toISOString(),
    words: data.words,
  };
  const existing = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as SceneIndex)
    : undefined;
  // Unchanged: `generatedAt` keeps saying when the data last changed.
  if (existing?.dataHash === dataHash && existing.version === index.version) {
    return { index: existing, rewritten: false, bytes };
  }
  writeAtomic(file, jsonText(index));
  return { index, rewritten: true, bytes };
}

function writeAtomic(file: URL, text: string): void {
  const temporary = new URL(`${file.href}.${process.pid}.tmp`);
  writeFileSync(temporary, text);
  renameSync(temporary, file);
}
