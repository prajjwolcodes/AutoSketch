// Which icon set each word's first picture comes from, and under which licence
// (docs/specs/08-icon-source.md §7): the coverage report's table of the new words.
import { shippedAnswer, usable, type LoadedSet, type WordResult } from "./coverage";

export type SourceRow = {
  prefix: string;
  /** The set's and its licence's names, as the set's own metadata has them. */
  name: string;
  licence: string;
  spdx: string | null;
  /** The licence isn't MIT, ISC, Apache-2.0 or CC BY. */
  flagged: boolean;
  /** Words whose first picture is from this set. */
  words: number;
  /** Of these, the ones that borrow it through an alias. */
  borrowed: number;
  /** Of these, the ones nothing else would draw. */
  only: number;
};

/** The licences the sets are meant to have, by SPDX id. Not CC BY-SA, -NC or -ND. */
const PLAIN_LICENCE = /^(MIT|ISC|Apache-2\.0|CC-BY-\d\.\d)$/;

/** One row per set, in the sets' order. */
export function sourceRows(
  results: readonly WordResult[],
  sets: readonly Pick<LoadedSet, "config" | "set">[],
): SourceRow[] {
  return sets.map(({ config: { prefix }, set: { info } }) => {
    const words = results.filter((result) => shippedAnswer(result)?.startsWith(`${prefix}:`));
    const drawnOtherwise = ({ quickdraw, options }: WordResult) =>
      quickdraw !== null || options.some((option) => option.set !== prefix && usable(option));
    const spdx = info.license.spdx ?? null;
    return {
      prefix,
      name: info.name,
      licence: info.license.title,
      spdx,
      flagged: spdx === null || !PLAIN_LICENCE.test(spdx),
      words: words.length,
      borrowed: words.filter(({ served }) => served?.via === "alias").length,
      only: words.filter((result) => !drawnOtherwise(result)).length,
    };
  });
}
