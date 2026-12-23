// Writes the served icon data, apps/api/public/data/icons/ (docs/specs/08-icon-source.md §4):
// index.json and one bucket per first character of the key. Deterministic: the same packages,
// data/lettering.json and review/deny.json give the same bytes. Refuses to run unless the folder's
// NOTICE.txt has each shipped set's licence (§6, src/notice.ts).
// Usage: pnpm --filter icons build-data
import { fileURLToPath } from "node:url";
import { buildIconData, ICONS_DIR, setInfo, writeIconData } from "./src/build";
import { loadChecks, loadSets } from "./src/load";
import { assertNotice } from "./src/notice";
import { SETS } from "./src/sets";
import { packageVersion } from "./src/upstream";

async function main(): Promise<void> {
  const sets = await loadSets(SETS);
  const checks = await loadChecks(sets);
  if (checks.filter === undefined || checks.deny === undefined) {
    throw new Error("the automatic filter and review/deny.json must both be loaded");
  }
  const info = sets.map((loaded) =>
    setInfo(loaded, {
      packageVersion: packageVersion(`@iconify-json/${loaded.config.prefix}`),
      upstreamVersion: checks.upstream[loaded.config.prefix]?.version,
    }),
  );
  const data = buildIconData({
    sets,
    info,
    filter: checks.filter,
    lettering: checks.lettering,
    deny: checks.deny,
  });
  // Before anything is written: every set's licence must be in NOTICE.txt (spec 08 §6).
  await assertNotice(ICONS_DIR, data.sets);
  const written = await writeIconData(ICONS_DIR, data, new Date());

  console.log(
    "| Set | Clean names | Not drawable | Category | Lettering | Rejected | Earlier set | Served |",
  );
  console.log("|---|---|---|---|---|---|---|---|");
  for (const { prefix } of data.sets) {
    const c = data.counts[prefix]!;
    console.log(
      `| ${prefix} | ${c.names} | ${c.notDrawable} | ${c.category} | ${c.lettering} | ${c.deniedIcon} | ${c.shadowed} | ${c.served} |`,
    );
  }
  const total = written.files.reduce((sum, f) => sum + f.bytes, 0);
  const largest = [...written.files].sort((a, b) => b.bytes - a.bytes)[0];
  console.log(
    `\n${data.keys.length} keys served; ${data.deniedKeys.length} left out for review/deny.json's words (${data.deniedKeys.join(", ")}); ` +
      `deniedWords: ${data.deniedWords.length}.`,
  );
  console.log(
    `${written.files.length} buckets, ${(total / 1024).toFixed(0)} KB in all; largest ${largest?.name} ${((largest?.bytes ?? 0) / 1024).toFixed(0)} KB.` +
      (written.removed.length > 0 ? ` Removed: ${written.removed.join(", ")}.` : ""),
  );
  console.log(
    `index.json: dataHash ${written.index.dataHash}, ` +
      (written.rewritten
        ? `written at ${written.index.generatedAt}`
        : `unchanged since ${written.index.generatedAt}`) +
      `, in ${fileURLToPath(ICONS_DIR)}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
