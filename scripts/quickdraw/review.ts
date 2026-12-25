// Serves the doodle review (docs/specs/04-backend-api.md §2a) at http://127.0.0.1:3202 until stopped
// (Ctrl+C). Its "Export rejects" button writes scripts/quickdraw/review/rejected-doodles.json; `build-data` then
// takes those doodles out of the data.
// Usage: pnpm --filter quickdraw review [--port=3202] [--only=face,fan]
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createReviewServer } from "@autosketch/icons/review-server";
import { makeDoodlesPage } from "./src/doodle-review";
import { REJECTS, REJECTS_FILE } from "./src/rejects";

const { values } = parseArgs({
  options: { port: { type: "string", default: "3202" }, only: { type: "string" } },
});
const server = createReviewServer({
  html: await makeDoodlesPage(values.only),
  kind: REJECTS,
  file: fileURLToPath(REJECTS_FILE),
  label: "scripts/quickdraw/review/rejected-doodles.json",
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
  console.log(`Review page: http://127.0.0.1:${values.port}/ (Ctrl+C to stop)`);
});
