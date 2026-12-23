// Combination mode's turn word (docs/specs/07-word-choice.md §6): the drawer's two chosen words,
// joined by the game's joiner ("first+second", spec 02 §2).

export type CombinationParts = { first: string; second: string };

/**
 * Splits a Combination-mode turn word on `joiner`, which the extension passes from
 * `skribbl/selectors.ts` (the game's constant lives there).
 * - `null`: the word has no joiner, so it isn't a Combination word.
 * - `{ first, second }`: exactly two parts, each trimmed and non-empty.
 * - `"malformed"`: anything else with a joiner ("C++", "a+b+c", "+b", "a+").
 */
export function splitCombination(
  word: string,
  joiner: string,
): CombinationParts | "malformed" | null {
  if (!word.includes(joiner)) return null;
  const parts = word.split(joiner).map((part) => part.trim());
  const [first, second] = parts;
  if (parts.length !== 2 || !first || !second) return "malformed";
  return { first, second };
}
