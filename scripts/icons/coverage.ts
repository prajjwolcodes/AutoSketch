// Prints the numbers of docs/reports/coverage-*.md and writes out/coverage.json (every word with
// its Quick, Draw! resolution, what ships for it and its icon options, filter and review results
// included). What ships is the API's own resolveWord over apps/api's committed data (T8.12).
// Usage: pnpm --filter icons coverage [--extra=iconoir,hugeicons --extra-dir=<dir>]
//   [--save-answers=v1.2]
//   --extra: more sets to compare (unfiltered), unpacked @iconify-json packages in <dir>/<prefix>/.
//   --save-answers: write what ships now to data/answers.json, as the named release's answers.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { normalizeWord, wordIcons } from "@autosketch/shared";
import { changeSince, writeAnswers } from "./src/answers";
import { buildIconData } from "./src/build";
import {
  analyzeWords,
  atLeastOne,
  drawn,
  iconCase,
  iconDrawn,
  reviewable,
  shippedAnswer,
  type IconCandidate,
  type WordResult,
} from "./src/coverage";
import { emptyDenyList } from "./src/deny";
import { describeExclusion, SYMBOLIC_CATEGORIES } from "./src/filter";
import { iconDrawing } from "./src/icon-drawing";
import { loadSets, parseExtra } from "./src/load";
import { loadRun, warnIfStale } from "./src/run";
import { shippedFromBuild } from "./src/shipped";
import { sourceRows } from "./src/sources";
import { WORD_LIST } from "./src/words";

const OUT_DIR = new URL("./out/", import.meta.url);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      extra: { type: "string" },
      "extra-dir": { type: "string" },
      "save-answers": { type: "string" },
    },
  });
  const run = await loadRun();
  warnIfStale(run);
  const { sets, checks, words, results, answers } = run;
  const prefixes = sets.map((s) => s.config.prefix);
  // What build-data would ship with no filter and no deny list, matched the same way: what icons
  // matched before either.
  const unfilteredShipped = shippedFromBuild(
    run.files,
    buildIconData({
      sets,
      info: run.iconIndex.sets,
      filter: () => null,
      lettering: {},
      deny: emptyDenyList(),
    }),
  );
  const unfiltered = analyzeWords(words, sets, unfilteredShipped);

  const n = results.length;
  const pct = (d: number) => `${((100 * d) / n).toFixed(1)}%`;
  const p3 = (d: number) => `${(100 * atLeastOne(n, d, 3)).toFixed(1)}%`;
  const quickdraw = results.filter((r) => r.quickdraw !== null && !r.wordDenied);
  /** Drawable words, as the API answers: any Quick, Draw! rule (rule 5 where no icon beats it), or an icon. */
  const drawable = (list: readonly WordResult[]) => list.filter(drawn).length;
  const has = (r: WordResult, prefixesHere: readonly string[]) =>
    r.options.some((o) => o.drawable && prefixesHere.includes(o.set));

  console.log(`Word list: ${n} words, ${WORD_LIST.url} (revision ${WORD_LIST.revision})`);
  for (const s of sets) {
    console.log(
      `Set ${s.config.prefix}: ${[s.set.info.name, s.set.info.version, s.set.info.license.spdx].filter(Boolean).join(" ")}, ` +
        `${s.index.size} clean names; categories from ${checks.upstream[s.config.prefix]?.source ?? "none"}; ` +
        `${checks.unlisted[s.config.prefix]?.length ?? 0} icons it uses not listed upstream`,
    );
  }
  console.log(
    `review/deny.json: ${checks.deny.words.length} words, ${checks.deny.icons.length} icons; ` +
      `data/lettering.json: ${Object.keys(checks.lettering).length} icons; data/allow.json: ${checks.allow.size} names`,
  );
  console.log(
    `List words nothing draws because they are rejected, or the plural of a rejected word: ${results
      .filter((r) => r.wordDenied)
      .map((r) => r.word)
      .join(", ")}.`,
  );
  console.log(
    `Matching: the API's resolveWord over apps/api's data: ${run.iconIndex.keys.length} icon keys, ` +
      `dataHash ${run.iconIndex.dataHash}; ` +
      (run.stale.length === 0
        ? "it agrees with the sets, the filter and review/deny.json for every list word."
        : `older than them for ${run.stale.length} words (see the warning above).`),
  );
  const via: Record<string, number> = {};
  for (const r of quickdraw) via[r.quickdraw!.via] = (via[r.quickdraw!.via] ?? 0) + 1;
  console.log(
    `\nQuick, Draw! alone, with its aliases: ${quickdraw.length} = ${pct(quickdraw.length)}, P(≥1 of 3) ${p3(quickdraw.length)}; by rule ${JSON.stringify(via)}`,
  );

  // Before the filter, set by set (as in the first report), plus any --extra sets.
  const extraConfigs = parseExtra(values.extra);
  if (extraConfigs.length > 0 && values["extra-dir"] === undefined) {
    throw new Error("--extra needs --extra-dir");
  }
  const extra = await loadSets(extraConfigs, values["extra-dir"]);
  // Only the options are read from this: extra sets aren't in the served data.
  const compared =
    extra.length === 0 ? unfiltered : analyzeWords(words, [...sets, ...extra], unfilteredShipped);
  console.log(
    "\nBefore the filter: icons for words Quick, Draw! doesn't cover, sets added in order:",
  );
  console.log("| Set | Words it has | + new words | Total drawable | Share |");
  console.log("|---|---|---|---|---|");
  let cumulative: string[] = [];
  let previous = 0;
  for (const prefix of [...prefixes, ...extraConfigs.map((c) => c.prefix)]) {
    cumulative = [...cumulative, prefix];
    const restBefore = compared.filter((r) => r.quickdraw === null);
    const own = restBefore.filter((r) => has(r, [prefix])).length;
    const total = restBefore.filter((r) => has(r, cumulative)).length;
    console.log(
      `| ${prefix} | ${own} | +${total - previous} | ${quickdraw.length + total} | ${pct(quickdraw.length + total)} |`,
    );
    previous = total;
  }

  // The automatic filter over this list's candidates, per set.
  console.log("\nAutomatic filter, candidates for list words icons would draw:");
  console.log("| Set | Candidates | Dropped: category | Dropped: lettering | Left |");
  console.log("|---|---|---|---|---|");
  const optionsOf = (prefix: string) => {
    const ids = new Map<string, IconCandidate>();
    for (const r of results.filter(iconCase)) {
      for (const o of r.options) if (o.set === prefix && o.drawable) ids.set(o.icon, o);
    }
    return ids;
  };
  for (const prefix of prefixes) {
    const ids = optionsOf(prefix);
    const all = [...ids.values()];
    const byCategory = all.filter((c) => c.excluded?.kind === "category").length;
    const byLettering = all.filter((c) => c.excluded?.kind === "lettering").length;
    console.log(
      `| ${prefix} | ${all.length} | ${byCategory} | ${byLettering} | ${all.length - byCategory - byLettering} |`,
    );
  }
  for (const prefix of prefixes) {
    const counts = (SYMBOLIC_CATEGORIES[prefix] ?? []).map((category) => {
      const ids = [...optionsOf(prefix).values()].filter(
        (c) => c.excluded?.kind === "category" && c.excluded.categories.includes(category),
      );
      return `${category} ${ids.length}`;
    });
    console.log(`- ${prefix} categories dropped (list candidates): ${counts.join(", ")}`);
  }

  const before = unfiltered.filter(iconDrawn);
  const after = results.filter(iconDrawn);
  const afterFilterOnly = results.filter((r) => iconCase(r) && r.options.some(reviewable));
  const lost = unfiltered.filter((r, i) => iconDrawn(r) && !afterFilterOnly.includes(results[i]!));
  const id = (r: WordResult) => (r.served === null ? null : `${r.served.set}:${r.served.icon}`);
  const fellBack = results.filter(
    (r, i) => iconDrawn(r) && iconDrawn(unfiltered[i]!) && id(unfiltered[i]!) !== id(r),
  );
  console.log(
    `\nIcon-drawn words: ${before.length} before the filter, ${afterFilterOnly.length} after it` +
      `, ${after.length} after review/deny.json` +
      `; ${fellBack.length} moved to a later icon (another set's, or another form's)`,
  );
  console.log(`Lost to the filter (${lost.length}):`);
  for (const r of lost) {
    const i = unfiltered.indexOf(r);
    const filtered = results[i]!;
    const reasons = filtered.options
      .filter((o) => o.drawable && o.excluded !== undefined)
      .map((o) => `${o.set}:${o.icon} (${describeExclusion(o.excluded!)})`);
    console.log(
      `- ${r.word}${r.quickdraw ? ` [rule 5 draws ${r.quickdraw.category}]` : ""}: ${reasons.join("; ")}`,
    );
  }

  const dAfter = drawable(results);
  const dBefore = drawable(unfiltered);
  const dLast = answers.words.size;
  const last = `${answers.release}, the last release`;
  console.log("\n| Scenario | Drawable words | Share | P(≥1 of 3) |");
  console.log("|---|---|---|---|");
  console.log(`| ${last} | ${dLast} | ${pct(dLast)} | ${p3(dLast)} |`);
  console.log(
    `| Quick, Draw! alone | ${quickdraw.length} | ${pct(quickdraw.length)} | ${p3(quickdraw.length)} |`,
  );
  console.log(`| With icons, before the filter | ${dBefore} | ${pct(dBefore)} | ${p3(dBefore)} |`);
  console.log(
    `| Now: icons after the filter and the deny list | ${dAfter} | ${pct(dAfter)} | ${p3(dAfter)} |`,
  );

  console.log("\nP(at least one drawable among k offered words):");
  console.log(`| k | ${last} | Now |`);
  console.log("|---|---|---|");
  for (const k of [1, 2, 3, 4, 5]) {
    console.log(
      `| ${k} | ${(100 * atLeastOne(n, dLast, k)).toFixed(1)}% | ${(100 * atLeastOne(n, dAfter, k)).toFixed(1)}% |`,
    );
  }
  const share = dAfter / n;
  console.log(
    `\nCombination mode (both words must be drawable): a random pair ${(100 * share * share).toFixed(1)}%; ` +
      `with 3 choices for each word, a drawable pair is on offer ${(100 * atLeastOne(n, dAfter, 3) ** 2).toFixed(1)}% of the time ` +
      `(${answers.release}: ${(100 * atLeastOne(n, dLast, 3) ** 2).toFixed(1)}%).`,
  );

  // What draws the words now, and what "Draw another" has for them (spec 03 §7).
  const by: Record<string, number> = {};
  for (const { match } of results) {
    if (match === null) continue;
    const kind = `${match.source === "icons" ? "icons" : "Quick, Draw!"} ${match.via}`;
    by[kind] = (by[kind] ?? 0) + 1;
  }
  console.log(`\nDrawn by: ${JSON.stringify(by)}`);
  const pictures = after.map(
    ({ match }) =>
      wordIcons(match?.source === "icons" ? match.keys.map((k) => run.shipped.iconsOf(k)) : [])
        .length,
  );
  const more = pictures.filter((count) => count > 1).length;
  console.log(
    `"Draw another": ${dAfter - after.length} words have a Quick, Draw! category's drawings; of the ${after.length} ` +
      `icon words, ${more} have 2 to ${Math.max(...pictures)} pictures and ${after.length - more} only one.`,
  );

  // Against the last release.
  const since = (change: ReturnType<typeof changeSince>) =>
    results.filter((r) => changeSince(answers, r.word, shippedAnswer(r)) === change);
  console.log(
    `\nSince ${answers.release}: ${since("new").length} words more, ${since("same").length} as before.`,
  );
  const rows = sourceRows(since("new"), sets);
  console.log(
    "\nWhere the new words' first pictures come from. Licences as in each set's own metadata " +
      "(name, SPDX id); anything but MIT, ISC, Apache-2.0 or CC BY is flagged:",
  );
  console.log("| Set | New words | Borrowed by alias | Nothing else draws | Licence |");
  console.log("|---|---|---|---|---|");
  for (const row of rows) {
    console.log(
      `| ${row.name} (${row.prefix}) | ${row.words} | ${row.borrowed} | ${row.only} | "${row.licence}" (${row.spdx ?? "no SPDX id"})${row.flagged ? " FLAGGED" : ""} |`,
    );
  }
  const fromSets = rows.reduce((sum, row) => sum + row.words, 0);
  console.log(
    `${fromSets} from icon sets; the other ${since("new").length - fromSets} from Quick, Draw! (CC BY 4.0) by alias.`,
  );
  console.log(`Another first picture (${since("changed").length}):`);
  for (const r of since("changed")) {
    console.log(`- ${r.word}: ${answers.words.get(normalizeWord(r.word))} → ${shippedAnswer(r)}`);
  }
  console.log(
    `Not drawn any more (${since("lost").length}): ${since("lost")
      .map((r) => r.word)
      .join(", ")}`,
  );

  const conflicts = results.filter((r) => r.quickdraw?.via === "partial" && r.served !== null);
  console.log(
    `\nRule 5 words an icon now draws (${conflicts.length}): ${conflicts.map((r) => `${r.word} (${id(r)}, not ${r.quickdraw!.category})`).join("; ")}`,
  );

  // Plural fall-through: the word's own key has icons, none of them usable, so another form's is.
  const crossForm = results.filter(
    (r) => r.served?.via === "plural" && r.options.some((o) => o.via === "exact"),
  );
  console.log(
    `\nDrawn under another form because the word's own icons can't be used (${crossForm.length}):`,
  );
  for (const r of crossForm) {
    const skipped = r.options
      .filter((o) => o.via === "exact")
      .map(
        (o) =>
          `${o.set}:${o.icon} ${
            !o.drawable
              ? `not drawable (${o.reason})`
              : o.excluded
                ? describeExclusion(o.excluded)
                : o.denied
                  ? "rejected in the review"
                  : "not served"
          }`,
      );
    console.log(`- ${r.word}: ${id(r)} (${r.served!.key}); ${skipped.join("; ")}`);
  }

  // The whole index: every clean name of the shipped sets, as build-data will serve them.
  console.log("\nWhole index (every clean name, not only list words):");
  console.log(
    "| Set | Clean names | Not drawable | Dropped: category | Dropped: lettering | Denied | Left |",
  );
  console.log("|---|---|---|---|---|---|---|");
  const served = new Set<string>();
  const deniedIcons = new Set(checks.deny.icons);
  for (const { config, set, index } of sets) {
    let notDrawable = 0;
    let byCategory = 0;
    let byLettering = 0;
    let denied = 0;
    for (const [key, entry] of index) {
      const excluded = checks.filter(config.prefix, entry.icon, key);
      if (!iconDrawing(set.json, entry.icon).ok) notDrawable++;
      else if (excluded?.kind === "category") byCategory++;
      else if (excluded?.kind === "lettering") byLettering++;
      else if (deniedIcons.has(`${config.prefix}:${entry.icon}`)) denied++;
      else served.add(key);
    }
    console.log(
      `| ${config.prefix} | ${index.size} | ${notDrawable} | ${byCategory} | ${byLettering} | ${denied} | ${index.size - notDrawable - byCategory - byLettering - denied} |`,
    );
  }
  const allKeys = new Set(sets.flatMap((s) => [...s.index.keys()]));
  console.log(
    `Keys: ${allKeys.size} clean names in all, ${served.size} served after the filter; ` +
      `the committed index has ${run.iconIndex.keys.length}.`,
  );

  await mkdir(OUT_DIR, { recursive: true });
  const file = new URL("coverage.json", OUT_DIR);
  await writeFile(file, JSON.stringify(results, null, 1));
  console.log(`\nWrote ${fileURLToPath(file)}`);
  if (values["save-answers"] !== undefined) {
    await writeAnswers(values["save-answers"], results);
    console.log(`Wrote data/answers.json: ${dAfter} words, as ${values["save-answers"]}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
