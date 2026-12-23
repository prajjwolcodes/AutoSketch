// What the word routes share (docs/specs/04-backend-api.md §3–4): the input limits, the language
// rule, and how a word is matched, so /api/v1/drawing and /api/v1/resolve always agree.
import { resolveCategory, type ApiError, type Resolution } from "@autosketch/shared";
import { aliases, categories } from "./drawings";

/** Longest accepted word, in Unicode characters. */
export const MAX_WORD_LENGTH = 64;

/** Most entries one `/api/v1/resolve` request may ask about. The game offers at most 5. */
export const MAX_RESOLVE_WORDS = 10;

/**
 * skribbl.io joins a Combination-mode word's two parts with this (spec 02 §2; the extension's copy is
 * `COMBINATION_JOINER` in its `skribbl/selectors.ts`). A word containing it never matches (spec 04
 * §3, spec 07 §6): v1.1 sends each part on its own, and a v1.0 copy sending the joined word would
 * otherwise get a wrong drawing ("eye+baseball bat" → bat).
 */
export const COMBINATION_JOINER = "+";

/** `lang` defaults to English; "en" and any "en-*" tag count, case-insensitively. */
export function isEnglish(lang: string | null): boolean {
  const tag = (lang ?? "en").toLowerCase();
  return tag === "en" || tag.startsWith("en-");
}

/**
 * The category a word gets, or null. The Combination rule is checked on the word as sent, since
 * normalizing would drop the "+".
 */
export function matchWord(word: string): Resolution | null {
  if (word.includes(COMBINATION_JOINER)) return null;
  return resolveCategory(word, categories, aliases);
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
