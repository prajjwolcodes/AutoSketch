// Word → Quick, Draw! category (docs/specs/04-backend-api.md §3).
import type { MatchVia } from "../api";
import { normalizeWord } from "./normalize";

/** The alias file, `apps/api/data/aliases.json`. Keys and entries are in normalized form. */
export type AliasTable = {
  /** skribbl.io word → category name exactly as in categories.txt. */
  aliases: Record<string, string>;
  /** Words that never match, whatever a rule would give (e.g. "dog house" → "house" via rule 5). */
  deny: readonly string[];
};

export type Resolution = { category: string; via: MatchVia };

/** Rule 5 only applies to phrases of 2 up to this many words. */
export const MAX_PARTIAL_WORDS = 3;

/**
 * Finds the category for a skribbl.io word. All comparisons are between normalized forms; the
 * result is the category name as given in `categories`. A denied word returns null at once;
 * otherwise the rules are tried in order:
 * 1. exact: the word is a category;
 * 2. alias: the alias table maps the word to a category;
 * 3. plural: the word minus a final "s", minus a final "es", or plus "s" is a category;
 * 4. compact: the word without spaces and hyphens equals a category without them;
 * 5. partial: a phrase of 2–3 space-separated words whose last word is a category on its own.
 * No match: null.
 */
export function resolveCategory(
  word: string,
  categories: readonly string[],
  aliases: AliasTable,
): Resolution | null {
  const normal = normalizeWord(word);
  if (normal === "" || aliases.deny.some((entry) => normalizeWord(entry) === normal)) return null;

  const byNormal = new Map<string, string>();
  for (const category of categories) {
    const key = normalizeWord(category);
    if (!byNormal.has(key)) byNormal.set(key, category);
  }
  const found = (via: MatchVia, key: string): Resolution | null => {
    const category = byNormal.get(key);
    return category === undefined ? null : { category, via };
  };

  // 1. Exact.
  const exact = found("exact", normal);
  if (exact) return exact;

  // 2. Alias. A target that is not a category is ignored (the alias file test catches it).
  for (const [key, target] of Object.entries(aliases.aliases)) {
    if (normalizeWord(key) === normal) {
      const alias = found("alias", normalizeWord(target));
      if (alias) return alias;
    }
  }

  // 3. Singular/plural.
  for (const form of pluralForms(normal)) {
    const plural = found("plural", form);
    if (plural) return plural;
  }

  // 4. Compact: without spaces and hyphens.
  const compactWord = compact(normal);
  for (const [key, category] of byNormal) {
    if (compact(key) === compactWord) return { category, via: "compact" };
  }

  // 5. Partial: the last word of a short phrase, if it is a category by itself. In English
  // compounds the last word is usually the head ("polar bear" is a bear, a "cow boy" is not a cow).
  const words = normal.split(" ");
  const last = words.at(-1);
  if (last !== undefined && words.length >= 2 && words.length <= MAX_PARTIAL_WORDS) {
    return found("partial", last);
  }
  return null;
}

/** Rule 3's candidates, in the order tried: minus "s", minus "es", plus "s". */
function pluralForms(word: string): string[] {
  const forms: string[] = [];
  if (word.endsWith("s")) forms.push(word.slice(0, -1));
  if (word.endsWith("es")) forms.push(word.slice(0, -2));
  forms.push(`${word}s`);
  return forms.filter((form) => form !== "");
}

function compact(word: string): string {
  return word.replace(/[\s-]/gu, "");
}
