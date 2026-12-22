// Picks the rate limiter from the environment (docs/specs/04-backend-api.md §4 "Abuse limits"):
// Upstash Redis when a REST URL and token are set, otherwise per-instance memory.
import { RateLimiter, type RateLimitVerdict } from "./rate-limit";
import { RedisRateLimiter, upstashRunner, type ScriptRunner } from "./redis-rate-limit";

/** Requests per IP per rolling minute. */
export const RATE_LIMIT = 60;
export const RATE_WINDOW_MS = 60_000;

export type Limiter = {
  check(key: string): RateLimitVerdict | Promise<RateLimitVerdict>;
};

type Env = Record<string, string | undefined>;

/** The pair to use: UPSTASH_REDIS_REST_* first, then what Vercel's integration sets (KV_REST_API_*). */
export function redisCredentials(env: Env): { url: string; token: string } | undefined {
  const pairs = [
    [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN],
    [env.KV_REST_API_URL, env.KV_REST_API_TOKEN],
  ];
  for (const [url, token] of pairs) {
    const u = url?.trim();
    const t = token?.trim();
    if (u && t) return { url: u, token: t };
  }
  return undefined;
}

export type LimiterFromEnvOptions = {
  env?: Env;
  warn?: (message: string) => void;
  /** Builds the script runner for these credentials (tests replace Upstash). */
  runner?: (url: string, token: string) => ScriptRunner;
};

export function limiterFromEnv({
  env = process.env,
  warn = (message) => console.warn(message),
  runner = upstashRunner,
}: LimiterFromEnvOptions = {}): Limiter {
  const credentials = redisCredentials(env);
  if (credentials) {
    return new RedisRateLimiter({
      run: runner(credentials.url, credentials.token),
      limit: RATE_LIMIT,
      windowMs: RATE_WINDOW_MS,
      warn,
    });
  }
  const memory = new RateLimiter({ limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });
  let told = false;
  return {
    check(key) {
      if (!told) {
        // On the first request, not at import, so `next build` doesn't print it.
        told = true;
        warn(
          "AutoSketch rate limit: no Redis configured (KV_REST_API_URL and KV_REST_API_TOKEN), " +
            "counting in this instance's memory only",
        );
      }
      return memory.check(key);
    },
  };
}
