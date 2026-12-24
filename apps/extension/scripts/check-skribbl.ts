// T10.9: does skribbl.io still look the way AutoSketch knows it (docs/specs/10-skribbl-updates.md §7a)?
// GitHub runs this once a day (.github/workflows/skribbl-check.yml) and opens an issue if not. By hand:
//
//   pnpm --filter extension check:skribbl            shows what changed, if anything
//   pnpm --filter extension check:skribbl --accept   the new game.js works: store its hash
//
// Exit code 1 if the check couldn't be done, or if something changed and there is no issue about it.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { findMissing } from "./skribbl-browser.ts";
import { checkSkribbl } from "./skribbl-check.ts";

const SEEN = new URL("skribbl-seen.json", import.meta.url);
const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_STEP_SUMMARY, GITHUB_TOKEN } = process.env;
// The browser would inherit it, and it runs skribbl.io's script.
delete process.env.GITHUB_TOKEN;

/** In the log and, on GitHub, on the run's page. */
function say(text: string): void {
  console.log(`${text}\n`);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${text}\n\n`);
}

try {
  const fine = await checkSkribbl({
    accept: process.argv.includes("--accept"),
    today: new Date().toISOString().slice(0, 10),
    readSeen: () => readFileSync(SEEN, "utf8"),
    writeSeen: (text) => writeFileSync(SEEN, text),
    github:
      GITHUB_API_URL && GITHUB_REPOSITORY && GITHUB_TOKEN
        ? { api: GITHUB_API_URL, repository: GITHUB_REPOSITORY, token: GITHUB_TOKEN }
        : null,
    say,
    get: fetch,
    findMissing,
  });
  process.exitCode = fine ? 0 : 1;
} catch (error) {
  say(`The check couldn't be done: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
