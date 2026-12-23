// Serves the review page (docs/specs/08-icon-source.md §8) at http://127.0.0.1:3200 until stopped
// (Ctrl+C). Its "Export rejects" button writes scripts/icons/review/deny.json.
// Usage: pnpm --filter icons review [--port=3200]
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DENY_FILE, emptyDenyList } from "./src/deny";
import { renderReviewPage } from "./src/preview";
import { buildReview } from "./src/review-data";
import { createReviewServer } from "./src/review-server";
import { loadRun, runNotes, warnIfStale } from "./src/run";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { port: { type: "string", default: "3200" } } });
  const run = await loadRun();
  warnIfStale(run);
  const page = buildReview(run.results, run.sets, run.checks.deny ?? emptyDenyList(), {
    generatedAt: new Date(),
    notes: runNotes(run),
  });
  const server = createReviewServer({
    html: renderReviewPage(page),
    denyFile: fileURLToPath(DENY_FILE),
    denyLabel: "scripts/icons/review/deny.json",
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(
      error.code === "EADDRINUSE"
        ? `Port ${values.port} is in use: is a review server already running? Use it, stop it, or pass --port=.`
        : error.message,
    );
    process.exitCode = 1;
  });
  server.listen(Number(values.port), "127.0.0.1", () => {
    console.log(
      `${page.words.length} words to review, ${page.dropped.length} dropped by the filter.`,
    );
    console.log(`Review page: http://127.0.0.1:${values.port}/ (Ctrl+C to stop)`);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
