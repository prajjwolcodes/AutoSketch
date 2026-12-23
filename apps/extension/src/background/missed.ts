// The missed-words list (docs/specs/07-word-choice.md §7) in chrome.storage.local. The background is
// its only writer, and its writes run one after another, like the settings writes (spec 01). The
// popup reads it and asks the background (CLEAR_MISSED_WORDS) to empty it. Never sent anywhere.
import {
  addMissedWord,
  normalizeWord,
  parseMissedWords,
  type MissedWord,
  type MissedWordsData,
} from "@autosketch/shared";
import { COMBINATION_JOINER } from "../skribbl/selectors";

export const MISSED_KEY = "missed-words";

/** The part of `chrome.storage.local` used here. */
export type LocalArea = {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};

/** A miss to record: a turn word with no drawing, or an offered word that isn't drawable. */
export type Miss = { word: string; turn: boolean };

export type MissedWordsStore = {
  /** Records the misses, in order. Words with a `+` (a joined Combination word) are skipped. */
  add(misses: readonly Miss[]): Promise<void>;
  clear(): Promise<void>;
  /** Newest first. */
  list(): Promise<MissedWord[]>;
};

export function createMissedWordsStore({
  local,
  now = Date.now,
}: {
  local: LocalArea;
  /** Clock for `lastAt`. Default `Date.now`. */
  now?: () => number;
}): MissedWordsStore {
  let queue: Promise<unknown> = Promise.resolve();
  /** Runs after every earlier read and write, whether they failed or not. */
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  const read = async () => parseMissedWords((await local.get(MISSED_KEY))[MISSED_KEY]);
  const write = (words: MissedWord[]) => {
    const data: MissedWordsData = { version: 1, words };
    return local.set({ [MISSED_KEY]: data });
  };

  return {
    add(misses) {
      const kept = misses.filter(
        ({ word }) => !word.includes(COMBINATION_JOINER) && normalizeWord(word) !== "",
      );
      if (kept.length === 0) return Promise.resolve();
      return serial(async () => {
        let words = await read();
        const at = now();
        for (const { word, turn } of kept) words = addMissedWord(words, word, turn, at);
        await write(words);
      });
    },
    clear: () => serial(() => write([])),
    list: () => serial(read),
  };
}
