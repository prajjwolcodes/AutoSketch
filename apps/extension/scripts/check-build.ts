// T6.3: checks the production builds in .output/ (run `pnpm --filter extension check:build`, which
// builds Chrome and Edge first). Prints each file's size and the totals, and exits 1 if a build is
// over PRD NFR3's 300 KB or its manifest asks for other access than spec 05 §1. Zips in .output/
// (`pnpm --filter extension zip`) are listed too, for the record.
// Store builds (`pnpm --filter extension zip:store`, spec 06 §4) are checked too, if present: no
// `key`, and the production API whatever apps/extension/.env says.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_API_BASE, resolveApiBase } from "../src/api-base.ts";
import {
  permissionProblems,
  sizeTotal,
  specPermissions,
  storeProblems,
  type SizedFile,
} from "./build-check.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUTPUT = join(ROOT, ".output");
const SPEC = fileURLToPath(new URL("../../../docs/specs/05-extension-ui.md", import.meta.url));
const TARGETS = ["chrome-mv3", "edge-mv3", "chrome-mv3-store", "edge-mv3-store"];

/** WXT_API_BASE as the build saw it: the environment, else apps/extension/.env. */
function apiBase(): string {
  if (process.env.WXT_API_BASE !== undefined) return resolveApiBase(process.env.WXT_API_BASE);
  const env = join(ROOT, ".env");
  const line = existsSync(env)
    ? readFileSync(env, "utf8")
        .split(/\r?\n/)
        .find((l) => l.startsWith("WXT_API_BASE="))
    : undefined;
  return resolveApiBase(line?.slice("WXT_API_BASE=".length));
}

function walk(dir: string): SizedFile[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [{ path, bytes: statSync(path).size }];
  });
}

const kb = (bytes: number) => `${(bytes / 1000).toFixed(2)} KB`;
const spec = readFileSync(SPEC, "utf8");
let failed = false;
let checked = 0;

for (const target of TARGETS) {
  const dir = join(OUTPUT, target);
  if (!existsSync(join(dir, "manifest.json"))) {
    console.log(`${target}: not built, skipped`);
    continue;
  }
  checked += 1;
  const files = walk(dir).sort((a, b) => b.bytes - a.bytes);
  const size = sizeTotal(files);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Record<
    string,
    unknown
  >;
  const store = target.endsWith("-store");
  const expected = specPermissions(spec, store ? DEFAULT_API_BASE : apiBase());
  const problems = [
    ...permissionProblems(manifest, expected),
    ...(store ? storeProblems(manifest) : []),
  ];
  console.log(`\n${target}: ${files.length} files, ${kb(size.total)} of ${kb(size.limit)}`);
  for (const file of files) {
    console.log(
      `  ${kb(file.bytes).padStart(10)}  ${relative(dir, file.path).replaceAll("\\", "/")}`,
    );
  }
  console.log(`  permissions ${JSON.stringify(manifest.permissions ?? [])}`);
  console.log(`  host_permissions ${JSON.stringify(manifest.host_permissions ?? [])}`);
  console.log(`  key ${"key" in manifest ? "present (fixed ID)" : "absent"}`);
  if (!size.ok) problems.push(`${kb(size.total)} is not under ${kb(size.limit)} (PRD NFR3)`);
  for (const problem of problems) console.log(`  PROBLEM: ${problem}`);
  if (problems.length === 0)
    console.log(
      `  OK: under the size limit, access exactly as spec 05 §1${store ? ", no key" : ""}`,
    );
  failed ||= problems.length > 0;
}

const zips = existsSync(OUTPUT) ? readdirSync(OUTPUT).filter((name) => name.endsWith(".zip")) : [];
for (const zip of zips) console.log(`zip ${zip}: ${kb(statSync(join(OUTPUT, zip)).size)}`);

if (checked === 0) {
  console.log("No build to check: run pnpm --filter extension build first.");
  failed = true;
}
process.exit(failed ? 1 : 0);
