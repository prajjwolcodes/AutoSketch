// In-memory per-key rate limit over a sliding window (docs/specs/04-backend-api.md §4).
// The state lives in one server instance's memory: on Vercel, each instance counts on its own.
// Used when no Redis is configured (lib/limiter.ts), and as the reference in the Redis tests.

/** Requests per IP per rolling minute (spec 04 §4). Here, free of imports, for app/privacy too. */
export const RATE_LIMIT = 60;
export const RATE_WINDOW_MS = 60_000;

export type RateLimitVerdict =
  | { allowed: true; remaining: number }
  /** Redis failed, so the request was let through without being counted (redis-rate-limit.ts). */
  | { allowed: true; failedOpen: true }
  | { allowed: false; retryAfterSeconds: number };

export type RateLimiterOptions = {
  /** Requests allowed per key within any `windowMs`. */
  limit: number;
  windowMs: number;
  /** Injectable for tests. */
  now?: () => number;
};

export class RateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  /** Per key, the times of its requests still inside the window, oldest first. */
  private readonly hits = new Map<string, number[]>();
  private checks = 0;

  constructor({ limit, windowMs, now = Date.now }: RateLimiterOptions) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  /** Counts a request for `key`, unless it is over the limit (rejected requests are not counted). */
  check(key: string): RateLimitVerdict {
    const now = this.now();
    if (++this.checks % 1000 === 0) this.sweep(now);
    const times = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    const oldest = times[0];
    if (times.length >= this.limit && oldest !== undefined) {
      this.hits.set(key, times);
      // Seconds until the oldest counted request leaves the window and frees a slot.
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)),
      };
    }
    times.push(now);
    this.hits.set(key, times);
    return { allowed: true, remaining: this.limit - times.length };
  }

  /** Keys currently tracked (for tests). */
  get size(): number {
    return this.hits.size;
  }

  /** Forgets keys with no request inside the window, so memory doesn't grow with every IP seen. */
  private sweep(now: number): void {
    for (const [key, times] of this.hits) {
      const newest = times.at(-1);
      if (newest === undefined || now - newest >= this.windowMs) this.hits.delete(key);
    }
  }
}

/**
 * The client's IP: Vercel sets `x-real-ip` and puts the client first in `x-forwarded-for` (it
 * replaces whatever the client sent). Requests with neither share the key "unknown".
 */
export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}
