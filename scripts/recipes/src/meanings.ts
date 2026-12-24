// Where a word and its drawings don't say the same (docs/specs/11-scene-recipes.md §8b): words with
// drawings of two things, and words that share a picture with another word, which the scene goes by.
import type { Library } from "./library";
import type { Rules } from "./rules";
import { NO_CATEGORY, NO_COLOUR, type Colours, type Tables } from "./tables";

export type Split = {
  /** All words with the same drawings. */
  words: string[];
  /** Each category with those of the drawings that belong to it, that of the first drawing first. */
  places: { category: string; drawings: string[]; doodles: boolean }[];
};

/** Whether two of these are categories: a drawing in none isn't of a second thing that has a scene. */
export const isTwoThings = (categories: Iterable<string>): boolean =>
  new Set([...categories].filter((category) => category !== NO_CATEGORY)).size > 1;

/**
 * Every word whose drawings don't all belong in the same category: `two` where two of them belong in
 * different ones, and `partly` where the others are in none, and stay outlines.
 */
export function splitWords(
  tables: Tables,
  library: Library,
  rules: Rules,
): { two: Split[]; partly: Split[] } {
  const found = new Map<string, Split>();
  for (const word of Object.values(tables.words).flat().sort()) {
    const doodles = library.quickdrawOf(word) !== null;
    const places = new Map<string, string[]>();
    for (const { id } of library.drawingsOf(word)) {
      const category = rules.categoryOf(word, id);
      places.set(category, [...(places.get(category) ?? []), id]);
    }
    if (places.size < 2) continue;
    const key = JSON.stringify([...places]);
    const known = found.get(key);
    if (known !== undefined) known.words.push(word);
    else
      found.set(key, {
        words: [word],
        places: [...places].map(([category, drawings]) => ({ category, drawings, doodles })),
      });
  }
  const isTwo = ({ places }: Split) => isTwoThings(places.map(({ category }) => category));
  const all = [...found.values()];
  return { two: all.filter(isTwo), partly: all.filter((split) => !isTwo(split)) };
}

/** What a word's own entries say, and what those of its picture do. */
export type Borrowed = {
  word: string;
  own: { category: string; colours: Colours };
  picture: { category: string; colours: Colours };
};

/**
 * The words whose own entries say something else than those of every drawing that they have, each with
 * its first drawing in the word's own category, or its first of all if none is in it.
 */
export function borrowed(tables: Tables, library: Library, rules: Rules): Borrowed[] {
  return Object.entries(tables.words)
    .flatMap(([category, words]) =>
      words.flatMap((word) => {
        const own = { category, colours: tables.colours[word] ?? NO_COLOUR };
        const entries = library.drawingsOf(word).flatMap(({ id }) => rules.entryOf(word, id) ?? []);
        const inPlace = entries.filter((entry) => entry.category === category);
        const picture = inPlace[0] ?? entries[0];
        const isOwn = inPlace.some(({ colours }) => String(colours) === String(own.colours));
        if (picture === undefined || isOwn) return [];
        return { word, own, picture: { category: picture.category, colours: picture.colours } };
      }),
    )
    .sort((a, b) => a.word.localeCompare(b.word, "en"));
}
