// Prints the numbers of docs/reports/coverage-m8.md and writes out/coverage.json (every word with
// its Quick, Draw! resolution and each set's icon, filter and review results included).
// Usage: pnpm --filter icons coverage [--extra=iconoir,hugeicons --extra-dir=<dir>]
//   --extra: more sets to compare (unfiltered), unpacked @iconify-json packages in <dir>/<prefix>/.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { analyzeWords, atLeastOne, iconDrawn, reviewable, type WordResult } from "./src/coverage";
import { describeExclusion, SYMBOLIC_CATEGORIES } from "./src/filter";
import { iconDrawing } from "./src/icon-drawing";
import { loadSets, parseExtra, readQuickDraw } from "./src/load";
import { loadRun } from "./src/run";
import { WORD_LIST } from "./src/words";

const OUT_DIR = new URL("./out/", import.meta.url);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { extra: { type: "string" }, "extra-dir": { type: "string" } },
  });
  const run = await loadRun();
  const { sets, checks, words, results } = run;
  const prefixes = sets.map((s) => s.config.prefix);
  const { categories, aliases } = await readQuickDraw();
  // The same words with no filter and no deny list: what icons matched before either.
  const unfiltered = analyzeWords(words, categories, aliases, sets);

  const n = results.length;
  const pct = (d: number) => `${((100 * d) / n).toFixed(1)}%`;
  const p3 = (d: number) => `${(100 * atLeastOne(n, d, 3)).toFixed(1)}%`;
  const quickdraw = results.filter((r) => r.quickdraw !== null);
  /** Drawable words: any Quick, Draw! rule (rule 5 where no icon beats it), or an icon. */
  const drawable = (list: readonly WordResult[]) =>
    list.filter((r) => r.quickdraw !== null || iconDrawn(r)).length;

  console.log(`Word list: ${n} words, ${WORD_LIST.url} (revision ${WORD_LIST.revision})`);
  for (const s of sets) {
    console.log(
      `Set ${s.config.prefix}: ${[s.set.info.name, s.set.info.version, s.set.info.license.spdx].filter(Boolean).join(" ")}, ` +
        `${s.index.size} clean names; categories from ${checks.upstream[s.config.prefix]?.source}; ` +
        `${checks.unlisted[s.config.prefix]?.length ?? 0} icons it uses not listed upstream`,
    );
  }
  console.log(
    `review/deny.json: ${checks.deny?.words.length ?? 0} words, ${checks.deny?.icons.length ?? 0} icons; ` +
      `data/lettering.json: ${Object.keys(checks.lettering).length} icons`,
  );
  const via: Record<string, number> = {};
  for (const r of quickdraw) via[r.quickdraw!.via] = (via[r.quickdraw!.via] ?? 0) + 1;
  console.log(
    `\nToday (Quick, Draw! + aliases): ${quickdraw.length} = ${pct(quickdraw.length)}, P(≥1 of 3) ${p3(quickdraw.length)}; by rule ${JSON.stringify(via)}`,
  );

  // Before the filter, set by set (as in the first report), plus any --extra sets.
  const extraConfigs = parseExtra(values.extra);
  if (extraConfigs.length > 0 && values["extra-dir"] === undefined) {
    throw new Error("--extra needs --extra-dir");
  }
  const extra = await loadSets(extraConfigs, values["extra-dir"]);
  const compared =
    extra.length === 0 ? unfiltered : analyzeWords(words, categories, aliases, [...sets, ...extra]);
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
    const has = restBefore.filter((r) => r.icons[prefix]?.drawable === true).length;
    const total = restBefore.filter((r) => cumulative.some((p) => r.icons[p]?.drawable)).length;
    console.log(
      `| ${prefix} | ${has} | +${total - previous} | ${quickdraw.length + total} | ${pct(quickdraw.length + total)} |`,
    );
    previous = total;
  }

  // The automatic filter over this list's candidates, per set.
  console.log("\nAutomatic filter, candidates for list words icons would draw:");
  console.log("| Set | Candidates | Dropped: category | Dropped: lettering | Left |");
  console.log("|---|---|---|---|---|");
  const iconCase = (r: WordResult) => r.quickdraw === null || r.quickdraw.via === "partial";
  for (const prefix of prefixes) {
    const ids = new Map<string, WordResult["icons"][string]>();
    for (const r of results.filter(iconCase)) {
      const c = r.icons[prefix];
      if (c?.drawable) ids.set(c.icon, c);
    }
    const all = [...ids.values()];
    const byCategory = all.filter((c) => c.excluded?.kind === "category").length;
    const byLettering = all.filter((c) => c.excluded?.kind === "lettering").length;
    console.log(
      `| ${prefix} | ${all.length} | ${byCategory} | ${byLettering} | ${all.length - byCategory - byLettering} |`,
    );
  }
  for (const prefix of prefixes) {
    const counts = (SYMBOLIC_CATEGORIES[prefix] ?? []).map((category) => {
      const ids = new Set<string>();
      for (const r of results.filter(iconCase)) {
        const c = r.icons[prefix];
        if (c?.excluded?.kind === "category" && c.excluded.categories.includes(category))
          ids.add(c.icon);
      }
      return `${category} ${ids.size}`;
    });
    console.log(`- ${prefix} categories dropped (list candidates): ${counts.join(", ")}`);
  }

  const before = unfiltered.filter(iconDrawn);
  const after = results.filter(iconDrawn);
  const afterFilterOnly = results.filter(
    (r) => iconCase(r) && prefixes.some((p) => reviewable(r.icons[p])),
  );
  const lost = unfiltered.filter((r, i) => iconDrawn(r) && !afterFilterOnly.includes(results[i]!));
  const fellBack = results.filter(
    (r, i) => iconDrawn(r) && unfiltered[i]!.chosen !== null && unfiltered[i]!.chosen !== r.chosen,
  );
  console.log(
    `\nIcon-drawn words: ${before.length} before the filter, ${afterFilterOnly.length} after it` +
      (checks.deny !== undefined && (checks.deny.words.length > 0 || checks.deny.icons.length > 0)
        ? `, ${after.length} after review/deny.json`
        : "") +
      `; ${fellBack.length} moved to a later set's icon`,
  );
  console.log(`Lost to the filter (${lost.length}):`);
  for (const r of lost) {
    const i = unfiltered.indexOf(r);
    const filtered = results[i]!;
    const reasons = prefixes
      .filter((p) => filtered.icons[p]?.drawable)
      .map(
        (p) =>
          `${p}:${filtered.icons[p]!.icon} (${describeExclusion(filtered.icons[p]!.excluded!)})`,
      );
    console.log(
      `- ${r.word}${r.quickdraw ? ` [rule 5 draws ${r.quickdraw.category}]` : ""}: ${reasons.join("; ")}`,
    );
  }

  const dAfter = drawable(results);
  const dBefore = drawable(unfiltered);
  console.log("\n| Scenario | Drawable words | Share | P(≥1 of 3) |");
  console.log("|---|---|---|---|");
  console.log(
    `| Today | ${quickdraw.length} | ${pct(quickdraw.length)} | ${p3(quickdraw.length)} |`,
  );
  console.log(`| Icons, before the filter | ${dBefore} | ${pct(dBefore)} | ${p3(dBefore)} |`);
  console.log(
    `| Icons, after the filter${checks.deny?.words.length || checks.deny?.icons.length ? " and the deny list" : ""} | ${dAfter} | ${pct(dAfter)} | ${p3(dAfter)} |`,
  );

  console.log("\nP(at least one drawable among k offered words):");
  console.log("| k | Today | After the filter |");
  console.log("|---|---|---|");
  for (const k of [1, 2, 3, 4, 5]) {
    console.log(
      `| ${k} | ${(100 * atLeastOne(n, quickdraw.length, k)).toFixed(1)}% | ${(100 * atLeastOne(n, dAfter, k)).toFixed(1)}% |`,
    );
  }
  const share = dAfter / n;
  console.log(
    `\nCombination mode (both words must be drawable): a random pair ${(100 * share * share).toFixed(1)}%; ` +
      `with 3 choices for each word, a drawable pair is on offer ${(100 * atLeastOne(n, dAfter, 3) ** 2).toFixed(1)}% of the time ` +
      `(today ${(100 * atLeastOne(n, quickdraw.length, 3) ** 2).toFixed(1)}%).`,
  );

  const conflicts = results.filter((r) => r.quickdraw?.via === "partial" && r.chosen !== null);
  console.log(
    `\nRule 5 words an icon now draws (${conflicts.length}): ${conflicts.map((r) => `${r.word} (${r.chosen}:${r.icons[r.chosen!]!.icon}, not ${r.quickdraw!.category})`).join("; ")}`,
  );

  // The whole index: every clean name of the shipped sets, as build-data will serve them.
  console.log("\nWhole index (every clean name, not only list words):");
  console.log(
    "| Set | Clean names | Not drawable | Dropped: category | Dropped: lettering | Denied | Left |",
  );
  console.log("|---|---|---|---|---|---|---|");
  const served = new Set<string>();
  const deniedIcons = new Set(checks.deny?.icons ?? []);
  const deniedKeys = new Set((checks.deny?.words ?? []).map((w) => w.replace(/ /g, "-")));
  for (const { config, set, index } of sets) {
    let notDrawable = 0;
    let byCategory = 0;
    let byLettering = 0;
    let denied = 0;
    for (const [key, entry] of index) {
      if (!iconDrawing(set.json, entry.icon).ok) notDrawable++;
      else if (checks.filter?.(config.prefix, entry.icon)?.kind === "category") byCategory++;
      else if (checks.filter?.(config.prefix, entry.icon)?.kind === "lettering") byLettering++;
      else if (deniedIcons.has(`${config.prefix}:${entry.icon}`) || deniedKeys.has(key)) denied++;
      else served.add(key);
    }
    console.log(
      `| ${config.prefix} | ${index.size} | ${notDrawable} | ${byCategory} | ${byLettering} | ${denied} | ${index.size - notDrawable - byCategory - byLettering - denied} |`,
    );
  }
  const allKeys = new Set(sets.flatMap((s) => [...s.index.keys()]));
  console.log(`Keys: ${allKeys.size} clean names in all, ${served.size} served after the filter.`);

  await mkdir(OUT_DIR, { recursive: true });
  const file = new URL("coverage.json", OUT_DIR);
  await writeFile(file, JSON.stringify(results, null, 1));
  console.log(`\nWrote ${fileURLToPath(file)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
