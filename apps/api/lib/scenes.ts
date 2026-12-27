// The recipes for rich drawings that GET /api/v1/drawing serves with `scene=1` (docs/specs/11-scene-
// recipes.md §11), read from public/data/scenes/ on first use and then kept for the life of the server
// instance, as the drawings are.
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  normalizeWord,
  type Recipe,
  type SceneBucket,
  type SceneIndex,
  type SceneParts,
  type WordMatch,
  type WordScenes,
} from "@autosketch/shared";
import sceneIndexJson from "../public/data/scenes/index.json";

export const sceneIndex: SceneIndex = sceneIndexJson;

/** public/data/scenes/; next.config.ts's outputFileTracingIncludes ships it with the route. */
const SCENES_DIR = path.join(process.cwd(), "public", "data", "scenes");

const cache = new Map<string, Promise<unknown>>();

function load<T>(name: string): Promise<T> {
  let file = cache.get(name);
  if (file === undefined) {
    file = readFile(path.join(SCENES_DIR, `${name}.json`), "utf8").then(
      (text) => JSON.parse(text) as unknown,
    );
    // A failed read isn't cached, so the next request tries again.
    file.catch(() => cache.delete(name));
    cache.set(name, file);
  }
  return file as Promise<T>;
}

/** The letters and digits that have a file: a word with another first character has no recipe. */
const BUCKET = /^[a-z0-9]$/;

/**
 * A word's recipes with what they put around the word, or null if it has none. A word that isn't in our
 * list ("small police car") gets those of the picture that it is drawn with. A recipe only ever counts
 * for the drawings that it names, so none can be for the wrong picture.
 */
export async function loadScenes(word: string, match: WordMatch): Promise<WordScenes | null> {
  const picture =
    match.source === "icons" ? match.key.replaceAll("-", " ") : normalizeWord(match.category);
  for (const name of new Set([normalizeWord(word), picture])) {
    const letter = name.charAt(0);
    if (!BUCKET.test(letter)) continue;
    const { words } = await load<SceneBucket>(letter).catch(noFile);
    const found = Object.hasOwn(words, name) ? words[name] : undefined;
    if (found === undefined) continue;
    const { byHand = [], byRule = [] } = found;
    const parts = partsOf([...byHand, ...byRule], await load<SceneParts>("parts"));
    return { byHand, byRule, parts };
  }
  return null;
}

/** No word starts with that letter. */
function noFile(error: unknown): SceneBucket {
  if ((error as NodeJS.ErrnoException).code === "ENOENT") return { words: {} };
  throw error;
}

/** Of all parts those that these recipes use, each with the drawings that they may use. */
function partsOf(recipes: readonly Recipe[], { looks, drawings }: SceneParts): SceneParts {
  const parts: SceneParts = { looks: {}, drawings: {} };
  const use = (word: string, ids: readonly string[] | undefined) => {
    const known = new Set(parts.drawings[word]?.map(({ id }) => id));
    // In the library's order: where a recipe names none, the first that fits is drawn.
    parts.drawings[word] = (drawings[word] ?? []).filter(
      ({ id }) => known.has(id) || ids === undefined || ids.includes(id),
    );
    const look = looks[word];
    if (look !== undefined) parts.looks[word] = look;
  };
  for (const recipe of recipes) {
    for (const part of [...(recipe.props ?? []), ...(recipe.details ?? [])]) {
      if (part.word !== undefined) use(part.word, part.drawings ?? looks[part.word]?.drawings);
    }
    // "Cola" is drawn as a soda can, which is no drawing of the word itself. What is one, the answer
    // has anyway, and the data lists only what it hasn't.
    const { subject, drawings: named = [] } = recipe;
    if (subject !== undefined && subject !== recipe.word && Object.hasOwn(drawings, subject)) {
      use(subject, named);
    }
  }
  return parts;
}
