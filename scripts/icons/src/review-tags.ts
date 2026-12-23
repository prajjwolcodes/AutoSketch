// What each of a word's cards on the review page is for (docs/specs/08-icon-source.md §8). It
// changes with every click, so the page works it out itself: with these functions' own source text
// (`TAG_LOGIC`), not with a copy of the rules.
import { ALIKE_DISTANCE, differenceOrder } from "@autosketch/shared";

export type TagCard = {
  /** Reached through the word's alias, not its own name. */
  alias: boolean;
  rejected: boolean;
};

export type CardTag =
  /** The first picture of a turn. */
  | { tag: "used" }
  /** What "Draw another" gives on its `number`-th press. */
  | { tag: "another"; number: number }
  /** Left out: it looks like card `like`, which is shown. */
  | { tag: "alike"; like: number }
  /** An alias's icon, while the word has an icon of its own name. */
  | { tag: "spare" }
  | { tag: "rejected" };

/**
 * The tags of a word's cards, which are in the order the API tries them. As in `resolveWord`, an
 * alias counts only when no icon of the word's own name is left; the order of the pictures is
 * `wordIcons`' (spec 03 §7). `order` is the shared `differenceOrder`: passed in, so that this
 * function's source has no imports.
 */
export function cardTags(
  cards: readonly TagCard[],
  distance: (i: number, j: number) => number,
  order: typeof differenceOrder,
): CardTag[] {
  const left = cards.flatMap((card, i) => (card.rejected ? [] : [i]));
  const own = left.filter((i) => cards[i]?.alias === false);
  const pool = own.length > 0 ? own : left;
  const at = (k: number) => pool[k] ?? 0;
  const shown = order(pool.length, (a, b) => distance(at(a), at(b))).map(at);
  return cards.map((card, i) => {
    if (card.rejected) return { tag: "rejected" };
    const place = shown.indexOf(i);
    if (place === 0) return { tag: "used" };
    if (place > 0) return { tag: "another", number: place };
    if (!pool.includes(i)) return { tag: "spare" };
    const like = shown.reduce((a, b) => (distance(b, i) < distance(a, i) ? b : a));
    return { tag: "alike", like };
  });
}

/** `differenceOrder` and `cardTags` as plain JavaScript for the page. */
export const TAG_LOGIC = `
const ALIKE_DISTANCE = ${ALIKE_DISTANCE};
/** What the TypeScript compiler may wrap named functions in. */
const __name = (fn) => fn;
const differenceOrder = ${String(differenceOrder)};
const cardTags = ${String(cardTags)};
`;

/** Runs the text above once, so a build whose functions don't stand alone stops here. */
export function checkTagLogic(logic: string = TAG_LOGIC): void {
  const run = new Function(
    `"use strict"; ${logic}
     const cards = [{ alias: false, rejected: true }, { alias: true, rejected: false }, { alias: true, rejected: false }];
     return JSON.stringify(cardTags(cards, () => ALIKE_DISTANCE, differenceOrder));`,
  ) as () => string;
  const expected = '[{"tag":"rejected"},{"tag":"used"},{"tag":"another","number":1}]';
  if (run() !== expected) throw new Error("the review page's tag rules don't run on their own");
}
