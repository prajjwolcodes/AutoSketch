// The shared per-IP rate limit: an exact sliding-window log in Upstash Redis, one Lua script per
// request, failing open when Redis is unreachable (docs/specs/04-backend-api.md §4 "Abuse limits").
import { Redis } from "@upstash/redis";
import type { RateLimitVerdict } from "./rate-limit";

/**
 * KEYS[1]: the IP's sorted set. ARGV: now (ms), window (ms), limit, a unique member.
 * Returns {1, remaining} when the request is counted, {0, ms until a slot frees} when it is not.
 */
export const SLIDING_LOG_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call("ZREMRANGEBYSCORE", key, "-inf", now - window)
local count = redis.call("ZCARD", key)
if count < limit then
  redis.call("ZADD", key, now, ARGV[4])
  redis.call("PEXPIRE", key, window)
  return {1, limit - count - 1}
end
local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
return {0, tonumber(oldest[2]) + window - now}
`;

/** Runs SLIDING_LOG_SCRIPT with these keys and arguments and resolves to its reply. */
export type ScriptRunner = (keys: string[], args: string[]) => Promise<unknown>;

/** Longer than this and the request is let through (fail open). */
export const REDIS_TIMEOUT_MS = 500;
/** After a failure, Redis is skipped (requests allowed) for this long. */
export const REDIS_COOLDOWN_MS = 10_000;
/** At most one warning per this long. */
export const WARN_EVERY_MS = 60_000;
export const KEY_PREFIX = "autosketch:rl:";

export type RedisRateLimiterOptions = {
  run: ScriptRunner;
  /** Requests allowed per key within any `windowMs`. */
  limit: number;
  windowMs: number;
  now?: () => number;
  timeoutMs?: number;
  cooldownMs?: number;
  warn?: (message: string) => void;
  /** The sorted-set member for a request at `now`; unique, so same-millisecond requests all count. */
  member?: (now: number) => string;
  prefix?: string;
};

const FAILED_OPEN: RateLimitVerdict = { allowed: true, failedOpen: true };

export class RedisRateLimiter {
  private readonly options: Required<RedisRateLimiterOptions>;
  /** Until this time, Redis is not asked. */
  private skipUntil = -Infinity;
  private lastWarning = -Infinity;

  constructor(options: RedisRateLimiterOptions) {
    this.options = {
      now: Date.now,
      timeoutMs: REDIS_TIMEOUT_MS,
      cooldownMs: REDIS_COOLDOWN_MS,
      warn: (message) => console.warn(message),
      member: (now) => `${now}-${crypto.randomUUID()}`,
      prefix: KEY_PREFIX,
      ...options,
    };
  }

  /** Counts a request for `key` unless it is over the limit. Never rejects: on failure, allows. */
  async check(key: string): Promise<RateLimitVerdict> {
    const { run, limit, windowMs, now, timeoutMs, member, prefix } = this.options;
    const time = now();
    if (time < this.skipUntil) return FAILED_OPEN;
    try {
      const keys = [prefix + key];
      const args = [String(time), String(windowMs), String(limit), member(time)];
      return verdictFrom(await withTimeout(run(keys, args), timeoutMs));
    } catch (error) {
      this.failed(error);
      return FAILED_OPEN;
    }
  }

  private failed(error: unknown): void {
    const { now, cooldownMs, warn } = this.options;
    const time = now();
    this.skipUntil = time + cooldownMs;
    if (time - this.lastWarning < WARN_EVERY_MS) return;
    this.lastWarning = time;
    const reason = error instanceof Error ? error.message : String(error);
    try {
      warn(
        `AutoSketch rate limit: Redis failed (${reason}); allowing requests uncounted, ` +
          `trying again in ${cooldownMs / 1000} s`,
      );
    } catch {
      // A broken logger must not turn fail-open into a failed request.
    }
  }
}

/** The script's reply as a verdict; throws on anything else (treated as a Redis failure). */
function verdictFrom(reply: unknown): RateLimitVerdict {
  if (Array.isArray(reply) && reply.length === 2) {
    const [counted, value]: unknown[] = reply;
    if (Number.isInteger(value)) {
      const n = value as number;
      if (counted === 1 && n >= 0) return { allowed: true, remaining: n };
      if (counted === 0) {
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(n / 1000)) };
      }
    }
  }
  throw new Error(`unexpected script reply ${JSON.stringify(reply)}`);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Runs the script on Upstash over REST: EVALSHA, then EVAL if Redis doesn't have it cached yet.
 * No retries, and the HTTP request is aborted after `timeoutMs` (fail open handles the rest).
 */
export function upstashRunner(url: string, token: string, timeoutMs = REDIS_TIMEOUT_MS) {
  const redis = new Redis({
    url,
    token,
    retry: false,
    enableTelemetry: false,
    signal: () => AbortSignal.timeout(timeoutMs),
  });
  const script = redis.createScript<unknown>(SLIDING_LOG_SCRIPT);
  const run: ScriptRunner = (keys, args) => script.exec(keys, args);
  return run;
}
