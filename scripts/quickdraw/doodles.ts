// Writes out/doodles.html (gitignored): the doodle review (docs/specs/04-backend-api.md §2a) as a file.
// Opened from disk, its "Export rejects" downloads rejected-doodles.json; `pnpm --filter quickdraw review` serves the
// same page and saves review/rejected-doodles.json directly.
// Usage: pnpm --filter quickdraw doodles [--only=face,fan] [--out=doodles.html]
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { makeDoodlesPage } from "./src/doodle-review";

const { values } = parseArgs({
  options: { only: { type: "string" }, out: { type: "string", default: "doodles.html" } },
});
const out = new URL("./out/", import.meta.url);
await mkdir(out, { recursive: true });
const file = new URL(values.out, out);
await writeFile(file, await makeDoodlesPage(values.only));
console.log(`Wrote ${fileURLToPath(file)}`);
