// One pipeline run's inputs and word results, shared by the commands (coverage, preview, review).
import { analyzeWords, type LoadedSet, type WordResult } from "./coverage";
import { loadChecks, loadSets, readQuickDraw, type RunChecks } from "./load";
import { SETS } from "./sets";
import { readWordList } from "./words";

export type Run = {
  sets: LoadedSet[];
  checks: RunChecks;
  words: string[];
  results: WordResult[];
};

/** Loads the shipped sets, their checks (filter, deny list) and the word list, and analyzes it. */
export async function loadRun(): Promise<Run> {
  const sets = await loadSets(SETS);
  const checks = await loadChecks(sets);
  const { categories, aliases } = await readQuickDraw();
  const words = await readWordList();
  const results = analyzeWords(words, categories, aliases, sets, checks);
  return { sets, checks, words, results };
}

/** Plain-text lines about the run, for the top of the review page. */
export function runNotes({ sets, checks }: Run): string[] {
  return [
    `Sets in priority order: ${sets.map((s) => `${s.set.info.name} (${s.set.info.license.title})`).join(", ")}.`,
    `Categories from: ${sets.map((s) => checks.upstream[s.config.prefix]?.source ?? "none").join("; ")}.`,
    `review/deny.json when the page was made: ${checks.deny?.words.length ?? 0} words, ${checks.deny?.icons.length ?? 0} icons.`,
  ];
}
