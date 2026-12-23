// Which words the review page shows when it doesn't show them all (docs/specs/08-icon-source.md §8):
// a random sample of the new ones, with a count of the pictures rejected in it, or words by name.
import { createHash } from "node:crypto";
import { normalizeWord } from "@autosketch/shared";
import type { ReviewPage, ReviewWord } from "./preview";

/** The options `review` and `preview` share: which words the page has. */
export const PAGE_OPTIONS = {
  sample: { type: "string" },
  seed: { type: "string", default: "1" },
  words: { type: "string" },
} as const;

/** The page these options ask for; the whole page without `sample` and `words`. */
export function choosePage(
  page: ReviewPage,
  { sample, seed, words }: { sample?: string; seed: string; words?: string },
): ReviewPage {
  if (words !== undefined) {
    if (sample !== undefined) throw new Error("--sample and --words don't go together");
    const wanted = words.split(",").map(normalizeWord);
    const missing = wanted.filter((key) => !page.words.some((word) => word.key === key));
    if (missing.length > 0) throw new Error(`--words: not on the page: ${missing.join(", ")}`);
    return some(
      page,
      page.words.filter((word) => wanted.includes(word.key)),
    );
  }
  if (sample === undefined) return page;
  return samplePage(page, wholeNumber("--sample", sample), wholeNumber("--seed", seed));
}

/** The page with only these of its words. */
function some(page: ReviewPage, words: ReviewWord[]): ReviewPage {
  return { ...page, words, dropped: [], coverage: null };
}

function wholeNumber(option: string, value: string): number {
  if (!/^\d+$/.test(value)) throw new Error(`${option} needs a whole number, not "${value}"`);
  return Number(value);
}

/** The page with `count` of its new words, picked at random, in the page's order. */
export function samplePage(page: ReviewPage, count: number, seed: number): ReviewPage {
  const fresh = page.words.filter((word) => word.change === "new");
  const picked = new Set(pickSample(fresh, count, seed, (word) => word.key));
  const words = fresh.filter((word) => picked.has(word));
  return { ...some(page, words), sample: { of: fresh.length, seed } };
}

/**
 * `count` of the items, picked at random: the first ones in the order of a hash of the seed and each
 * item's key. So the same seed picks the same items, however they are ordered, and an item that goes
 * away changes none of the others.
 */
export function pickSample<T>(
  items: readonly T[],
  count: number,
  seed: number,
  keyOf: (item: T) => string,
): T[] {
  const rank = (item: T) =>
    createHash("sha256")
      .update(`${seed}:${keyOf(item)}`)
      .digest("hex");
  return items
    .map((item) => ({ item, rank: rank(item) }))
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
    .slice(0, count)
    .map(({ item }) => item);
}

/** A word of the sample: where the picture it came with is from, and whether that was rejected. */
export type SampledWord = { source: string; rejected: boolean };

/**
 * The picture is rejected with its icon, with the word, or with the word it is the plural of.
 * `sources` names each set by its prefix, and "quickdraw".
 */
export function sampledWord(
  { ships, blockedBy }: { ships: string; blockedBy: readonly string[] },
  rejects: { words: ReadonlySet<string>; icons: ReadonlySet<string> },
  sources: Readonly<Record<string, string>>,
): SampledWord {
  const prefix = ships.slice(0, ships.indexOf(":"));
  return {
    source: sources[prefix] ?? prefix,
    rejected: rejects.icons.has(ships) || blockedBy.some((word) => rejects.words.has(word)),
  };
}

/** "12 of 150 rejected (8.0%). Game Icons 7 of 53, Tabler Icons 2 of 21, …": most rejects first. */
export function sampleTally(words: readonly SampledWord[]): string {
  const sources = new Map<string, { all: number; rejected: number }>();
  for (const { source, rejected } of words) {
    const tally = sources.get(source) ?? { all: 0, rejected: 0 };
    tally.all++;
    if (rejected) tally.rejected++;
    sources.set(source, tally);
  }
  const rejected = words.filter((word) => word.rejected).length;
  const share = words.length === 0 ? 0 : (100 * rejected) / words.length;
  const each = [...sources]
    .sort(([, a], [, b]) => b.rejected - a.rejected || b.all - a.all)
    .map(([name, tally]) => `${name} ${tally.rejected} of ${tally.all}`);
  return `${rejected} of ${words.length} rejected (${share.toFixed(1)}%). ${each.join(", ")}.`;
}

/** The count for a page's own deny list, as the page starts with it: for the command line. */
export function pageTally({ words, deny, sources }: ReviewPage): string {
  const rejects = { words: new Set(deny.words), icons: new Set(deny.icons) };
  return sampleTally(
    words.map(({ ships, blockedBy }) =>
      sampledWord({ ships: ships ?? "", blockedBy }, rejects, sources),
    ),
  );
}

/** `sampledWord` and `sampleTally` as plain JavaScript: the page counts with their own source text. */
export const SAMPLE_LOGIC = `
const sampledWord = ${String(sampledWord)};
const sampleTally = ${String(sampleTally)};
`;
