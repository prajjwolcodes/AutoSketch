// The store zips (docs/specs/06-testing-release.md §4): `wxt zip` for Chrome and Edge with
// AUTOSKETCH_STORE=1, which wxt.config.ts reads to leave our `key` out of the manifest (the store
// gives the item its own) and to write .output/<browser>-mv3-store/ and …-<browser>-store.zip.
// Then the same checks as check:build, plus "no key" for the store builds.
// Run with `pnpm --filter extension zip:store`.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const env = { ...process.env, AUTOSKETCH_STORE: "1" };

function run(command: string, args: string[], withEnv: NodeJS.ProcessEnv = process.env): void {
  // A shell, so the package scripts' PATH finds `wxt` (wxt.cmd on Windows).
  const result = spawnSync([command, ...args].join(" "), {
    cwd: ROOT,
    env: withEnv,
    shell: true,
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run("wxt", ["zip"], env);
run("wxt", ["zip", "-b", "edge"], env);
run("node", ["scripts/check-build.ts"]);
