// Serves the colour review (docs/specs/11-scene-recipes.md §9a) at http://127.0.0.1:3201 until stopped
// (Ctrl+C). Its "Export rejects" button writes scripts/recipes/review/rejects.json.
// Usage: pnpm --filter recipes review [--port=3201] [--words=bat,mouse]
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createReviewServer } from "@autosketch/icons/review-server";
import { makeColoursPage } from "./src/colour-review";
import { REJECTS, REJECTS_FILE } from "./src/rejects";

const { values } = parseArgs({
  options: { port: { type: "string", default: "3201" }, words: { type: "string" } },
});
const html = await makeColoursPage(values.words);
mkdirSync(new URL("./", REJECTS_FILE), { recursive: true });
const server = createReviewServer({
  html,
  kind: REJECTS,
  file: fileURLToPath(REJECTS_FILE),
  label: "scripts/recipes/review/rejects.json",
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
