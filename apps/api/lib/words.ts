// What the word routes share (docs/specs/04-backend-api.md §3–4): the input limits, the language
// rule, and how a word is matched, so /api/v1/drawing and /api/v1/resolve always agree.
import {
  resolveWord,
  wordDataFrom,
  type ApiError,
  type WordData,
  type WordMatch,
} from "@autosketch/shared";
import { aliases, index } from "./drawings";
import { iconIndex } from "./icons";

/** Longest accepted word, in Unicode characters. */
export const MAX_WORD_LENGTH = 64;

/** Most entries one `/api/v1/resolve` request may ask about. The game offers at most 5. */
export const MAX_RESOLVE_WORDS = 10;

/** `lang` defaults to English; "en" and any "en-*" tag count, case-insensitively. */
export function isEnglish(lang: string | null): boolean {
  const tag = (lang ?? "en").toLowerCase();
  return tag === "en" || tag.startsWith("en-");
}

/**
 * What `resolveWord` reads: the bundled categories, aliases and icon index, through
 * `wordDataFrom`, which the icon pipeline's coverage report and review page call too.
 */
export const wordData: WordData = wordDataFrom({ index, aliases, icons: iconIndex });

/**
 * What a word draws, or null (spec 08 §2): the Combination rule, rejected words, Quick, Draw! rules
 * 1–4, icons, icon aliases, then rule 5. The Combination rule is checked on the word as sent, since
 * normalizing would drop the "+".
 */
export function matchWord(word: string): WordMatch | null {
  return resolveWord(word, wordData);
}

/** Over the length limit, counted in Unicode characters (an emoji is one). */
export function tooLong(word: string): boolean {
  return [...word].length > MAX_WORD_LENGTH;
}

/**
 * `/api/v1/resolve`'s `words`: split on commas, each entry trimmed, empty entries skipped. Returns
 * the entries, or the 400 to send, checked in spec 07 §5's order.
 */
export function parseWords(value: string | null): string[] | ApiError["error"] {
  const words = (value ?? "")
    .split(",")
    .map((word) => word.trim())
    .filter((word) => word !== "");
  if (words.length === 0) return "missing-words";
  if (words.length > MAX_RESOLVE_WORDS) return "too-many-words";
  if (words.some(tooLong)) return "word-too-long";
  return words;
}

/** A 400 with its error code, never cached. */
export function badRequest(error: ApiError["error"]): Response {
  const body: ApiError = { error };
  return Response.json(body, { status: 400, headers: { "Cache-Control": "no-store" } });
}
