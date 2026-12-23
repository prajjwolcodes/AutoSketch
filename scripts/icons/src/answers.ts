// data/answers.json: what the last release drew for each word of the skribbl.io list. The coverage
// report and the review page compare with it, to show which words and first pictures are new
// (docs/specs/08-icon-source.md §8). Written by `pnpm --filter icons coverage --save-answers=<release>`.
import { readFile, writeFile } from "node:fs/promises";
import { normalizeWord } from "@autosketch/shared";
import { shippedAnswer, type Answer, type WordResult } from "./coverage";
import { ICON_ID } from "./deny";

export type Answers = {
  /** The release whose answers these are: "v1.1". */
  release: string;
  /** Normalized word → what drew it. A word that isn't here had no drawing. */
  words: ReadonlyMap<string, Answer>;
};

export const ANSWERS_FILE = new URL("../data/answers.json", import.meta.url);

/**
 * How a word's answer compares with the last release's: `new` (nothing drew it), `changed` (another
 * first picture), `same`, `lost` (nothing draws it now), or null (never drawn).
 */
export type Change = "new" | "changed" | "same" | "lost" | null;

export function changeSince({ words }: Answers, word: string, answer: Answer | null): Change {
  const before = words.get(normalizeWord(word)) ?? null;
  if (before === null) return answer === null ? null : "new";
  if (answer === null) return "lost";
  return answer === before ? "same" : "changed";
}

export async function readAnswers(file: URL | string = ANSWERS_FILE): Promise<Answers> {
  return parseAnswers(JSON.parse(await readFile(file, "utf8")));
}

export function parseAnswers(value: unknown): Answers {
  const { version, release, words } = (value ?? {}) as Record<string, unknown>;
  if (version !== 1 || typeof release !== "string" || release === "") {
    throw new Error("data/answers.json: expected version 1 and a release name");
  }
  if (typeof words !== "object" || words === null || Array.isArray(words)) {
    throw new Error("data/answers.json: words must be an object");
  }
  for (const [word, answer] of Object.entries(words)) {
    const good =
      typeof answer === "string" && (answer.startsWith("quickdraw:") || ICON_ID.test(answer));
    if (normalizeWord(word) !== word || !good) {
      throw new Error(`data/answers.json: bad entry ${JSON.stringify(word)}`);
    }
  }
  return { release, words: new Map(Object.entries(words as Record<string, Answer>)) };
}

/** The file for what ships now: one word per line, sorted. */
export function formatAnswers(release: string, results: readonly WordResult[]): string {
  const words = results
    .flatMap((result) => {
      const answer = shippedAnswer(result);
      return answer === null ? [] : [[normalizeWord(result.word), answer] as const];
    })
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `${JSON.stringify({ version: 1, release, words: Object.fromEntries(words) }, null, 2)}\n`;
}

export async function writeAnswers(release: string, results: readonly WordResult[]): Promise<void> {
  await writeFile(ANSWERS_FILE, formatAnswers(release, results));
}
