// The missed-words list (docs/specs/07-word-choice.md §7): the words AutoSketch couldn't draw, kept
// on this device only, so the alias table can grow from real games. Pure list logic; the extension's
// background stores it in chrome.storage.local.
import { normalizeWord } from "./normalize";

/** Entries kept; the oldest goes first. About 6 KB. */
export const MISSED_WORDS_LIMIT = 100;

export type MissedWord = {
  /** The newest spelling seen, trimmed. */
  word: string;
  /** How many times it was missed. */
  count: number;
  /** When it was last missed, in ms since the epoch. */
  lastAt: number;
  /** True once it has come up as a word you had to draw (not only as an offered word). */
  turn: boolean;
};

/** What `chrome.storage.local` holds under `missed-words`: newest first. */
export type MissedWordsData = { version: 1; words: MissedWord[] };

/**
 * The list with one more miss of `word`, newest first. A repeat, by `normalizeWord`, moves to the
 * front with `count` + 1, the newest spelling, and `turn` set if this one was a turn. A word with
 * nothing left after normalizing isn't recorded. At most `MISSED_WORDS_LIMIT` entries.
 */
export function addMissedWord(
  words: readonly MissedWord[],
  word: string,
  turn: boolean,
  at: number,
): MissedWord[] {
  const key = normalizeWord(word);
  if (key === "") return [...words];
  const previous = words.find((entry) => normalizeWord(entry.word) === key);
  const entry: MissedWord = {
    word: word.trim(),
    count: (previous?.count ?? 0) + 1,
    lastAt: at,
    turn: turn || (previous?.turn ?? false),
  };
  return [entry, ...words.filter((other) => other !== previous)].slice(0, MISSED_WORDS_LIMIT);
}

/**
 * The stored value, checked: anything that isn't version 1 reads as empty, invalid entries and
 * later repeats of a word are left out, and at most `MISSED_WORDS_LIMIT` entries are kept.
 */
export function parseMissedWords(value: unknown): MissedWord[] {
  if (typeof value !== "object" || value === null) return [];
  const { version, words } = value as Record<string, unknown>;
  if (version !== 1 || !Array.isArray(words)) return [];
  const seen = new Set<string>();
  const kept: MissedWord[] = [];
  for (const item of words) {
    if (typeof item !== "object" || item === null) continue;
    const { word, count, lastAt, turn } = item as Record<string, unknown>;
    if (typeof word !== "string" || typeof turn !== "boolean") continue;
    if (!Number.isInteger(count) || (count as number) < 1 || !Number.isFinite(lastAt)) continue;
    const key = normalizeWord(word);
    if (key === "" || seen.has(key)) continue;
    seen.add(key);
    kept.push({ word, count: count as number, lastAt: lastAt as number, turn });
    if (kept.length === MISSED_WORDS_LIMIT) break;
  }
  return kept;
}
