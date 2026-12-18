// Word normalization (docs/specs/04-backend-api.md §3), used to compare skribbl.io words with
// Quick, Draw! category names.

/**
 * Lowercases, removes diacritics ("é" → "e"; NFKD also folds compatibility forms such as
 * full-width letters), strips punctuation except spaces and hyphens, collapses whitespace and trims.
 * Letters and digits of any script are kept.
 */
export function normalizeWord(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/\p{M}/gu, "") // combining marks left by NFKD, i.e. the diacritics
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}
