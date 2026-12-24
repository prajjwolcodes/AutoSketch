// Serves the review page (docs/specs/08-icon-source.md §8) at http://127.0.0.1:3200 until stopped
// (Ctrl+C). Its "Export rejects" button writes scripts/icons/review/deny.json.
// Usage: pnpm --filter icons review [--port=3200] [--sample=150 --seed=1 | --words=robot,iron]
//   no options: every list word that icons or an alias draw, or would with a reject undone.
//   --sample: that many of the words new since the last release, at random; the same ones for the
//   same seed. --words: these words.
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DENY, DENY_FILE } from "./src/deny";
import { renderReviewPage } from "./src/preview";
import { createReviewServer } from "./src/review-server";
import { loadRun, reviewOf, warnIfStale } from "./src/run";
import { choosePage, PAGE_OPTIONS, pageTally } from "./src/sample";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { port: { type: "string", default: "3200" }, ...PAGE_OPTIONS },
  });
  const run = await loadRun();
  warnIfStale(run);
  const page = choosePage(reviewOf(run), values);
  const server = createReviewServer({
    html: renderReviewPage(page),
    kind: DENY,
    file: fileURLToPath(DENY_FILE),
    label: "scripts/icons/review/deny.json",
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
    console.log(`${page.words.length} words to review.`);
    if (page.sample !== null) console.log(`This sample: ${pageTally(page)}`);
    console.log(`Review page: http://127.0.0.1:${values.port}/ (Ctrl+C to stop)`);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
