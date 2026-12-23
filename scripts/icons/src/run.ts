// One pipeline run's inputs and word results, shared by the commands (coverage, preview, review).
// Words are matched as the API matches them: `resolveWord` over the API's committed data files.
import { analyzeWords, disagreements, type LoadedSet, type WordResult } from "./coverage";
import { emptyDenyList } from "./deny";
import { loadChecks, loadSets, type RunChecks } from "./load";
import { SETS } from "./sets";
import type { IconIndex, WordDataFiles } from "@autosketch/shared";
import { readShippedFiles, shippedFrom, type Shipped } from "./shipped";
import { readWordList } from "./words";

export type Run = {
  sets: LoadedSet[];
  checks: RunChecks;
  shipped: Shipped;
  /** The API's files `shipped` was made from, and its icon index. */
  files: WordDataFiles;
  iconIndex: IconIndex;
  words: string[];
  results: WordResult[];
  /** Words the committed data draws otherwise than the inputs say: run `build-data`. */
  stale: ReturnType<typeof disagreements>;
};

/**
 * Loads the shipped sets, their checks (filter, deny list), the API's committed data and the word
 * list, and analyzes the list.
 */
export async function loadRun(): Promise<Run> {
  const sets = await loadSets(SETS);
  const checks = await loadChecks(sets);
  const { files, buckets, iconIndex } = await readShippedFiles();
  const shipped = shippedFrom(files, buckets, iconIndex.dataHash);
  const words = await readWordList();
  const results = analyzeWords(words, sets, shipped, checks);
  const stale = disagreements(results, checks.deny ?? emptyDenyList());
  return { sets, checks, shipped, files, iconIndex, words, results, stale };
}

/** Says, on stderr, when the committed data and the inputs disagree; the run goes on. */
export function warnIfStale({ stale }: Run): void {
  if (stale.length === 0) return;
  console.warn(
    `Warning: apps/api/public/data/icons/ is older than the sets, the filter or review/deny.json ` +
      `for ${stale.length} words (e.g. ${stale
        .slice(0, 3)
        .map((s) => `${s.word}: ships ${s.ships ?? "nothing"}, now ${s.expected ?? "nothing"}`)
        .join("; ")}). Run pnpm --filter icons build-data to see what would ship.`,
  );
}

/** Plain-text lines about the run, for the top of the review page. */
export function runNotes({ sets, checks, shipped, stale }: Run): string[] {
  return [
    `Sets in priority order: ${sets.map((s) => `${s.set.info.name} (${s.set.info.license.title})`).join(", ")}.`,
    `Categories from: ${sets.map((s) => checks.upstream[s.config.prefix]?.source ?? "none").join("; ")}.`,
    `review/deny.json when the page was made: ${checks.deny?.words.length ?? 0} words, ${checks.deny?.icons.length ?? 0} icons.`,
    `Words are matched as the API matches them: resolveWord over apps/api's data (icon dataHash ${shipped.dataHash ?? "none"}).`,
    ...(stale.length === 0
      ? []
      : [
          `The data in apps/api is older than review/deny.json for ${stale.length} words: "used" ` +
            `shows what the next build-data would ship, not what ships now. Run pnpm --filter icons build-data.`,
        ]),
  ];
}
