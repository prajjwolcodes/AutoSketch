// T6.4's live check (docs/specs/04-backend-api.md §4 "Abuse limits"): 80 requests to /api/health
// from this machine, each on a new connection, 10 at a time. With the shared Redis limit, at most
// 60 get through and the rest are 429s with Retry-After, whichever instance answers each one.
// Run it at most once a minute: it uses this IP's quota.
//
//   node scripts/rate-limit-live.ts                         # production
//   node scripts/rate-limit-live.ts http://localhost:3001   # `pnpm --filter api dev`
import http from "node:http";
import https from "node:https";

const TOTAL = 80;
const CONCURRENCY = 10;
const LIMIT = 60;
const WINDOW_MS = 60_000;

type Result = { status: number; retryAfter: string | null; at: number } | { error: string };

const base = new URL(process.argv[2] ?? "https://auto-sketch.vercel.app");
const url = new URL("/api/health", base);
const client = url.protocol === "https:" ? https : http;

/** One GET on its own connection (no keep-alive agent), so the platform may route it anywhere. */
function get(): Promise<Result> {
  return new Promise((resolve) => {
    const at = Date.now();
    const request = client.get(
      url,
      { agent: false, headers: { connection: "close" } },
      (response) => {
        response.resume();
        response.on("end", () => {
          const retryAfter = response.headers["retry-after"];
          resolve({ status: response.statusCode ?? 0, retryAfter: retryAfter ?? null, at });
        });
      },
    );
    request.setTimeout(15_000, () => request.destroy(new Error("timed out")));
    request.on("error", (error) => resolve({ error: error.message }));
  });
}

const results: Result[] = [];
let started = 0;
async function worker(): Promise<void> {
  while (started < TOTAL) {
    started++;
    results.push(await get());
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const answered = results.filter((r) => "status" in r);
const errors = results.filter((r) => "error" in r);
const allowed = answered
  .filter((r) => r.status === 200)
  .map((r) => r.at)
  .sort((a, b) => a - b);
const limited = answered.filter((r) => r.status === 429);
const other = answered.filter((r) => r.status !== 200 && r.status !== 429);

// The most 200s that started within any 60 s.
let most = 0;
for (let i = 0, j = 0; j < allowed.length; j++) {
  while ((allowed[j] ?? 0) - (allowed[i] ?? 0) >= WINDOW_MS) i++;
  most = Math.max(most, j - i + 1);
}

const retryAfters = [...new Set(limited.map((r) => r.retryAfter ?? "missing"))];
console.log(`${url.href}: ${TOTAL} requests, new connection each, ${CONCURRENCY} at a time`);
console.log(`  200: ${allowed.length} (most in any 60 s: ${most})`);
console.log(`  429: ${limited.length}, Retry-After: ${retryAfters.join(", ") || "-"}`);
if (other.length) console.log(`  other: ${other.map((r) => r.status).join(", ")}`);
if (errors.length) console.log(`  errors: ${errors.map((r) => r.error).join("; ")}`);

const problems = [
  most > LIMIT && `more than ${LIMIT} allowed in 60 s`,
  limited.length === 0 && "nothing was limited",
  limited.some((r) => !r.retryAfter || !(Number(r.retryAfter) >= 1)) && "a 429 without Retry-After",
  (other.length > 0 || errors.length > 0) && "some requests failed",
].filter((p): p is string => typeof p === "string");
console.log(problems.length ? `FAIL: ${problems.join("; ")}` : "OK");
process.exitCode = problems.length ? 1 : 0;
