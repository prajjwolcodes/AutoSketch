// One pipeline run's inputs and word results, shared by the commands (coverage, preview, review).
// Words are matched as the API matches them: `resolveWord` over the API's committed data files.
import type { IconIndex, Stroke, WordDataFiles } from "@autosketch/shared";
import { readAnswers, type Answers } from "./answers";
import { analyzeWords, disagreements, type LoadedSet, type WordResult } from "./coverage";
import { loadShippedSets, type RunChecks } from "./load";
import type { ReviewPage } from "./preview";
import { buildReview } from "./review-data";
import { readSamples, readShippedFiles, shippedFrom, type Shipped } from "./shipped";
import { readWordList } from "./words";

/** How many of a Quick, Draw! category's drawings the review page shows for a word. */
const SAMPLES = 5;

export type Run = {
  sets: LoadedSet[];
  checks: RunChecks;
  shipped: Shipped;
  /** The API's files `shipped` was made from, and its icon index. */
  files: WordDataFiles;
  iconIndex: IconIndex;
  words: string[];
  results: WordResult[];
  /** What the last release drew (data/answers.json). */
  answers: Answers;
  /** Some drawings of each Quick, Draw! category that an alias maps to. */
  samples: ReadonlyMap<string, readonly (readonly Stroke[])[]>;
  /** Words the committed data draws otherwise than the inputs say: run `build-data`. */
  stale: ReturnType<typeof disagreements>;
};

/**
 * Loads the shipped sets, their checks (filter, deny list), the API's committed data, the last
 * release's answers and the word list, and analyzes the list.
 */
export async function loadRun(): Promise<Run> {
  const { sets, checks } = await loadShippedSets();
  const { files, index, buckets, iconIndex } = await readShippedFiles();
  const shipped = shippedFrom(files, buckets, iconIndex.dataHash);
  const samples = await readSamples(index, Object.values(files.aliases.aliases), SAMPLES);
  const answers = await readAnswers();
  const words = await readWordList();
  const results = analyzeWords(words, sets, shipped, checks);
  const stale = disagreements(results);
  return { sets, checks, shipped, files, iconIndex, words, results, answers, samples, stale };
}

/** The review page's content for this run (docs/specs/08-icon-source.md §8). */
export function reviewOf(run: Run): ReviewPage {
  const { results, sets, checks, shipped, answers, samples } = run;
  return buildReview(results, sets, checks.deny, {
    generatedAt: new Date(),
    notes: runNotes(run),
    data: shipped.data,
    answers,
    samples,
  });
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
function runNotes({ sets, checks, shipped, stale }: Run): string[] {
  return [
    `Sets in priority order: ${sets.map((s) => `${s.set.info.name} (${s.set.info.license.title})`).join(", ")}.`,
    `Categories from: ${sets.map((s) => checks.upstream[s.config.prefix]?.source ?? "none").join("; ")}.`,
    `data/allow.json: ${checks.allow.size} names. review/deny.json when the page was made: ${checks.deny.words.length} words, ${checks.deny.icons.length} icons.`,
    `Words are matched as the API matches them: resolveWord over apps/api's data (icon dataHash ${shipped.dataHash ?? "none"}).`,
    ...(stale.length === 0
      ? []
      : [
          `The data in apps/api is older than review/deny.json for ${stale.length} words: "used" ` +
            `shows what the next build-data would ship, not what ships now. Run pnpm --filter icons build-data.`,
        ]),
  ];
}
