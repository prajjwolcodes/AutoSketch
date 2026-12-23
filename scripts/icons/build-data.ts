// Writes the served icon data, apps/api/public/data/icons/ (docs/specs/08-icon-source.md §4):
// index.json and one bucket per first character of the key. Deterministic: the same packages,
// data/*.json and review/deny.json give the same bytes. Refuses to run unless the folder's
// NOTICE.txt has each shipped set's licence (§6, src/notice.ts). Then the artists' credits: their
// lines in NOTICE.txt, and the list the extension shows (src/credits.ts).
// Usage: pnpm --filter icons build-data
import { fileURLToPath } from "node:url";
import { creditArtists, readAuthorList } from "./src/authors";
import { buildIconData, ICONS_DIR, setInfo, writeIconData, writeTextAtomic } from "./src/build";
import { CREDITS_FILE, creditsText } from "./src/credits";
import { loadShippedSets } from "./src/load";
import { checkedNotice, NOTICE_NAME } from "./src/notice";
import { packageVersion } from "./src/upstream";

async function main(): Promise<void> {
  const { sets, checks } = await loadShippedSets();
  const info = sets.map((loaded) =>
    setInfo(loaded, {
      packageVersion: packageVersion(`@iconify-json/${loaded.config.prefix}`),
      upstreamVersion: checks.upstream[loaded.config.prefix]?.version,
    }),
  );
  const built = buildIconData({
    sets,
    info,
    filter: checks.filter,
    lettering: checks.lettering,
    deny: checks.deny,
  });
  const data = { ...built, sets: creditArtists(built, await readAuthorList()) };
  // Before anything is written: every set's licence must be in NOTICE.txt (spec 08 §6).
  const notice = await checkedNotice(ICONS_DIR, data.sets);
  const written = await writeIconData(ICONS_DIR, data, new Date());
  await writeTextAtomic(new URL(NOTICE_NAME, ICONS_DIR), notice);
  await writeTextAtomic(CREDITS_FILE, creditsText(data.sets));

  console.log(
    "| Set | Clean names | Not drawable | Category | Lettering | Rejected | Later | First |",
  );
  console.log("|---|---|---|---|---|---|---|---|");
  for (const { prefix } of data.sets) {
    const c = data.counts[prefix]!;
    console.log(
      `| ${prefix} | ${c.names} | ${c.notDrawable} | ${c.category} | ${c.lettering} | ${c.deniedIcon} | ${c.later} | ${c.served} |`,
    );
  }
  const total = written.files.reduce((sum, f) => sum + f.bytes, 0);
  const largest = [...written.files].sort((a, b) => b.bytes - a.bytes)[0];
  console.log(
    `\n${data.keys.length} keys served. Rejected words, which nothing draws (${data.deniedWords.length}): ` +
      `${data.deniedWords.join(", ")}.`,
  );
  console.log(
    `${written.files.length} buckets, ${(total / 1024).toFixed(0)} KB in all; largest ${largest?.name} ${((largest?.bytes ?? 0) / 1024).toFixed(0)} KB.` +
      (written.removed.length > 0 ? ` Removed: ${written.removed.join(", ")}.` : ""),
  );
  for (const { name, authors } of data.sets) {
    if (authors !== undefined) console.log(`Credits: ${authors.length} artists of ${name}.`);
  }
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
