// Prints the numbers of docs/reports/coverage-m8.md and writes out/coverage.json (every word with
// its Quick, Draw! resolution and icon matches).
// Usage: pnpm --filter icons coverage [--extra=iconoir,hugeicons --extra-dir=<dir>]
//   --extra: more sets to compare, unpacked @iconify-json packages in <dir>/<prefix>/.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { analyzeWords, atLeastOne, type WordResult } from "./src/coverage";
import { loadSets, parseExtra, readQuickDraw } from "./src/load";
import { SETS } from "./src/sets";
import { readWordList, WORD_LIST } from "./src/words";

const OUT_DIR = new URL("./out/", import.meta.url);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { extra: { type: "string" }, "extra-dir": { type: "string" } },
  });
  const sets = await loadSets(SETS);
  const extraConfigs = parseExtra(values.extra);
  if (extraConfigs.length > 0 && values["extra-dir"] === undefined) {
    throw new Error("--extra needs --extra-dir");
  }
  const extra = await loadSets(extraConfigs, values["extra-dir"]);
  const { categories, aliases } = await readQuickDraw();
  const words = await readWordList();
  const results = analyzeWords(words, categories, aliases, [...sets, ...extra]);

  const n = results.length;
  const pct = (d: number) => `${((100 * d) / n).toFixed(1)}%`;
  const quickdraw = results.filter((r) => r.quickdraw !== null);
  const rest = results.filter((r) => r.quickdraw === null);
  const drawableIn = (r: WordResult, prefixes: readonly string[]) =>
    prefixes.filter((p) => r.icons[p]?.drawable === true);
  const main = sets.map((s) => s.config.prefix);

  console.log(`Word list: ${n} words, ${WORD_LIST.url} (revision ${WORD_LIST.revision})`);
  console.log(
    `Sets: ${sets.map((s) => `${s.config.prefix} ${s.set.info.license.spdx} (${s.index.size} clean names)`).join(", ")}`,
  );
  const via: Record<string, number> = {};
  for (const r of quickdraw) via[r.quickdraw!.via] = (via[r.quickdraw!.via] ?? 0) + 1;
  console.log(
    `\nToday (Quick, Draw! + aliases): ${quickdraw.length} = ${pct(quickdraw.length)}; by rule ${JSON.stringify(via)}`,
  );

  console.log("\nIcons, for words Quick, Draw! doesn't cover (sets added in priority order):");
  console.log("| Set | Words it has | Drawable | Added | Total | Coverage |");
  console.log("|---|---|---|---|---|---|");
  let cumulative: string[] = [];
  let previous = 0;
  for (const prefix of [...main, ...extraConfigs.map((c) => c.prefix)]) {
    cumulative = [...cumulative, prefix];
    const has = rest.filter((r) => r.icons[prefix] !== undefined).length;
    const ok = rest.filter((r) => r.icons[prefix]?.drawable === true).length;
    const total = rest.filter((r) => drawableIn(r, cumulative).length > 0).length;
    console.log(
      `| ${prefix} | ${has} | ${ok} | +${total - previous} | ${quickdraw.length + total} | ${pct(quickdraw.length + total)} |`,
    );
    previous = total;
  }

  const iconWords = rest.filter((r) => drawableIn(r, main).length > 0);
  const perWord: Record<number, number> = {};
  for (const r of iconWords) {
    const k = drawableIn(r, main).length;
    perWord[k] = (perWord[k] ?? 0) + 1;
  }
  const only = (prefix: string) =>
    iconWords.filter((r) => drawableIn(r, main).join() === prefix).length;
  const withStroke = iconWords.filter((r) => drawableIn(r, ["tabler", "lucide"]).length > 0).length;
  const agreed = iconWords.filter((r) => drawableIn(r, main).length >= 2).length;
  console.log(
    `\nIcon words: ${iconWords.length}; sets per word ${JSON.stringify(perWord)}; ` +
      `Material Symbols only ${only("material-symbols")}, Phosphor only ${only("ph")}`,
  );

  console.log("\n| Scenario | Drawable words | Coverage | P(≥ 1 of 3) |");
  console.log("|---|---|---|---|");
  const scenario = (name: string, d: number) =>
    console.log(`| ${name} | ${d} | ${pct(d)} | ${(100 * atLeastOne(n, d, 3)).toFixed(1)}% |`);
  scenario("Today", quickdraw.length);
  scenario("+ icons, the 4 sets", quickdraw.length + iconWords.length);
  scenario(
    "+ icons, without Material Symbols-only words",
    quickdraw.length + iconWords.length - only("material-symbols"),
  );
  scenario("+ icons, Tabler and Lucide only", quickdraw.length + withStroke);
  scenario("+ icons, words 2+ sets agree on", quickdraw.length + agreed);

  console.log("\nP(at least one drawable among k offered words):");
  console.log("| k | Today | + icons (4 sets) |");
  console.log("|---|---|---|");
  for (const k of [1, 2, 3, 4, 5]) {
    console.log(
      `| ${k} | ${(100 * atLeastOne(n, quickdraw.length, k)).toFixed(1)}% | ${(100 * atLeastOne(n, quickdraw.length + iconWords.length, k)).toFixed(1)}% |`,
    );
  }

  const conflicts = results.filter(
    (r) => r.quickdraw?.via === "partial" && drawableIn(r, main).length > 0,
  );
  console.log(`\nRule 5 (partial) words that also have an exact icon (${conflicts.length}):`);
  for (const r of conflicts) {
    console.log(
      `- ${r.word} → ${r.quickdraw!.category}; icons ${drawableIn(r, main)
        .map((p) => `${p}:${r.icons[p]!.icon}`)
        .join(", ")}`,
    );
  }
  const partials = quickdraw.filter((r) => r.quickdraw!.via === "partial");
  console.log(
    `\nAll rule 5 matches (${partials.length}): ${partials.map((r) => `${r.word} → ${r.quickdraw!.category}`).join("; ")}`,
  );
  const proper = iconWords.filter((r) => /[A-Z]/.test(r.word));
  console.log(
    `\nCapitalized words (names, brands) matched by icons (${proper.length}): ` +
      proper
        .map(
          (r) =>
            `${r.word} [${drawableIn(r, main)
              .map((p) => `${p}:${r.icons[p]!.icon}`)
              .join(", ")}]`,
        )
        .join("; "),
  );

  await mkdir(OUT_DIR, { recursive: true });
  const file = new URL("coverage.json", OUT_DIR);
  await writeFile(file, JSON.stringify(results, null, 1));
  console.log(`\nWrote ${fileURLToPath(file)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
