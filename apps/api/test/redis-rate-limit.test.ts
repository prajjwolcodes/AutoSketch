// The shared rate limit (spec 04 §4 "Abuse limits"): the real Lua script on an in-process Redis
// (ioredis-mock runs Lua), and on a real Upstash database when UPSTASH_TEST_REDIS_REST_URL and
// UPSTASH_TEST_REDIS_REST_TOKEN are set; then fail-open on fakes that throw, hang or answer nonsense.
import { Redis } from "@upstash/redis";
import RedisMock from "ioredis-mock";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RateLimiter, type RateLimitVerdict } from "../lib/rate-limit";
import {
  KEY_PREFIX,
  REDIS_COOLDOWN_MS,
  REDIS_TIMEOUT_MS,
  RedisRateLimiter,
  SLIDING_LOG_SCRIPT,
  upstashRunner,
  WARN_EVERY_MS,
  type ScriptRunner,
} from "../lib/redis-rate-limit";

type Backend = {
  run: ScriptRunner;
  zcard(key: string): Promise<number>;
  pttl(key: string): Promise<number>;
};

function mockBackend(): Backend {
  const redis = new RedisMock();
  return {
    run: (keys, args) => redis.eval(SLIDING_LOG_SCRIPT, keys.length, ...keys, ...args),
    zcard: (key) => redis.zcard(key),
    pttl: (key) => redis.pttl(key),
  };
}

const UPSTASH_URL = process.env.UPSTASH_TEST_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_TEST_REDIS_REST_TOKEN;

function upstashBackend(): Backend {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) throw new Error("unreachable: the suite is skipped");
  const redis = new Redis({ url: UPSTASH_URL, token: UPSTASH_TOKEN, enableTelemetry: false });
  return {
    // A longer timeout than production's: this measures the script, not the network.
    run: upstashRunner(UPSTASH_URL, UPSTASH_TOKEN, 10_000),
    zcard: (key) => redis.zcard(key),
    pttl: (key) => redis.pttl(key),
  };
}

const backends = [
  { name: "ioredis-mock", make: mockBackend, skip: false, steps: 600 },
  { name: "Upstash", make: upstashBackend, skip: !UPSTASH_URL || !UPSTASH_TOKEN, steps: 120 },
];

/** A small deterministic PRNG (mulberry32), so a failing comparison can be replayed. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

for (const { name, make, skip, steps } of backends) {
  describe.skipIf(skip)(`the sliding-log script on ${name}`, { timeout: 120_000 }, () => {
    let backend: Backend;
    /** Fresh keys per test, so tests (and runs against a shared database) don't meet. */
    let prefix: string;
    const clock = { now: 0 };

    beforeEach(() => {
      backend = make();
      prefix = `${KEY_PREFIX}test:${crypto.randomUUID()}:`;
      clock.now = 1_766_400_000_000; // a realistic epoch-ms value
    });

    const limiter = (limit = 60, windowMs = 60_000) =>
      new RedisRateLimiter({
        run: backend.run,
        limit,
        windowMs,
        now: () => clock.now,
        prefix,
        timeoutMs: 10_000,
        warn: (message) => {
          throw new Error(`the script failed: ${message}`);
        },
      });

    it("counts 60 requests, then rejects with the seconds until the oldest leaves", async () => {
      const limit = limiter();
      for (let i = 1; i <= 60; i++) {
        expect(await limit.check("1.2.3.4")).toEqual({ allowed: true, remaining: 60 - i });
      }
      expect(await limit.check("1.2.3.4")).toEqual({ allowed: false, retryAfterSeconds: 60 });
      clock.now += 20_500;
      expect(await limit.check("1.2.3.4")).toEqual({ allowed: false, retryAfterSeconds: 40 });
    });

    it("slides: each slot frees exactly 60 s after its own request", async () => {
      const limit = limiter(3);
      await limit.check("ip"); // t = 0
      clock.now += 10_000;
      await limit.check("ip"); // t = 10 s
      await limit.check("ip");
      clock.now += 49_999; // t = 59.999 s: the first is still inside
      expect(await limit.check("ip")).toEqual({ allowed: false, retryAfterSeconds: 1 });
      clock.now += 1; // t = 60 s: it leaves
      expect(await limit.check("ip")).toEqual({ allowed: true, remaining: 0 });
      expect(await limit.check("ip")).toEqual({ allowed: false, retryAfterSeconds: 10 });
    });

    it("does not count rejected requests", async () => {
      const limit = limiter(2);
      await limit.check("ip"); // t = 0
      await limit.check("ip");
      clock.now += 30_000;
      for (let i = 0; i < 10; i++) expect((await limit.check("ip")).allowed).toBe(false);
      expect(await backend.zcard(`${prefix}ip`)).toBe(2);
      clock.now += 30_000; // t = 60 s: the two counted requests leave
      expect(await limit.check("ip")).toEqual({ allowed: true, remaining: 1 });
    });

    it("counts each IP under its own key, which expires a window after its last request", async () => {
      const limit = limiter(1);
      expect((await limit.check("1.1.1.1")).allowed).toBe(true);
      expect((await limit.check("1.1.1.1")).allowed).toBe(false);
      expect((await limit.check("2.2.2.2")).allowed).toBe(true);
      expect(await backend.zcard(`${prefix}1.1.1.1`)).toBe(1);
      const ttl = await backend.pttl(`${prefix}2.2.2.2`);
      expect(ttl).toBeGreaterThan(50_000);
      expect(ttl).toBeLessThanOrEqual(60_000);
    });

    it("counts requests in the same millisecond separately", async () => {
      const limit = limiter();
      expect(await limit.check("ip")).toEqual({ allowed: true, remaining: 59 });
      expect(await limit.check("ip")).toEqual({ allowed: true, remaining: 58 });
      expect(await limit.check("ip")).toEqual({ allowed: true, remaining: 57 });
      expect(await backend.zcard(`${prefix}ip`)).toBe(3);
    });

    it("agrees with the in-memory limiter on random traffic", async () => {
      for (const seed of name === "Upstash" ? [1] : [1, 2, 3]) {
        prefix = `${KEY_PREFIX}test:${crypto.randomUUID()}:`;
        const next = random(seed);
        const redis = limiter(5, 2_000);
        const memory = new RateLimiter({ limit: 5, windowMs: 2_000, now: () => clock.now });
        for (let step = 0; step < steps; step++) {
          // Mostly short gaps, some in the same millisecond, some across a whole window.
          const r = next();
          clock.now +=
            r < 0.2 ? 0 : r < 0.9 ? Math.floor(next() * 300) : Math.floor(next() * 2_500);
          const ip = `10.0.0.${Math.floor(next() * 3)}`;
          const expected: RateLimitVerdict = memory.check(ip);
          expect(await redis.check(ip), `seed ${seed}, step ${step}`).toEqual(expected);
        }
      }
    });
  });
}

describe("RedisRateLimiter, failing open", () => {
  const FAILED_OPEN = { allowed: true, failedOpen: true };
  const clock = { now: 0 };
  let warnings: string[];

  beforeEach(() => {
    clock.now = 1_000_000;
    warnings = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const limiter = (run: ScriptRunner) =>
    new RedisRateLimiter({
      run,
      limit: 60,
      windowMs: 60_000,
      now: () => clock.now,
      member: (now) => `${now}-m`,
      warn: (message) => warnings.push(message),
    });

  it("sends the key and the arguments the script reads", async () => {
    const calls: [string[], string[]][] = [];
    const verdict = await limiter((keys, args) => {
      calls.push([keys, args]);
      return Promise.resolve([1, 59]);
    }).check("1.2.3.4");
    expect(verdict).toEqual({ allowed: true, remaining: 59 });
    expect(calls).toEqual([[["autosketch:rl:1.2.3.4"], ["1000000", "60000", "60", "1000000-m"]]]);
  });

  it("turns a rejection's milliseconds into whole seconds, at least 1", async () => {
    const cases: [number, number][] = [
      [0, 1],
      [1, 1],
      [1_000, 1],
      [1_001, 2],
      [60_000, 60],
    ];
    for (const [ms, seconds] of cases) {
      const verdict = await limiter(() => Promise.resolve([0, ms])).check("ip");
      expect(verdict, `${ms} ms`).toEqual({ allowed: false, retryAfterSeconds: seconds });
    }
    expect(warnings).toEqual([]);
  });

  it("allows, uncounted, when the call throws or rejects, and says why", async () => {
    const thrown = await limiter(() => {
      throw new Error("bad URL");
    }).check("ip");
    expect(thrown).toEqual(FAILED_OPEN);
    const rejected = await limiter(() => Promise.reject(new Error("WRONGPASS"))).check("ip");
    expect(rejected).toEqual(FAILED_OPEN);
    expect(warnings).toEqual([
      "AutoSketch rate limit: Redis failed (bad URL); allowing requests uncounted, trying again in 10 s",
      "AutoSketch rate limit: Redis failed (WRONGPASS); allowing requests uncounted, trying again in 10 s",
    ]);
  });

  it("allows when Redis takes longer than 500 ms, and doesn't leave the timer behind", async () => {
    vi.useFakeTimers();
    const hanging = limiter(() => new Promise(() => {})).check("ip");
    let settled = false;
    void hanging.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(REDIS_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await hanging).toEqual(FAILED_OPEN);
    expect(warnings[0]).toContain("no answer within 500 ms");

    await limiter(() => Promise.resolve([1, 59])).check("ip");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("allows when the reply isn't the script's", async () => {
    const replies: unknown[] = [
      null,
      "OK",
      [],
      [1],
      [1, 2, 3],
      [2, 5],
      [1, -1],
      [1, "59"],
      [0, 1.5],
      [true, 59],
    ];
    for (const reply of replies) {
      clock.now += REDIS_COOLDOWN_MS + WARN_EVERY_MS;
      const verdict = await limiter(() => Promise.resolve(reply)).check("ip");
      expect(verdict, JSON.stringify(reply)).toEqual(FAILED_OPEN);
    }
    expect(warnings).toHaveLength(replies.length);
    expect(warnings[1]).toContain('unexpected script reply "OK"');
  });

  it("skips Redis for 10 s after a failure, then tries again", async () => {
    let calls = 0;
    let fail = true;
    const limit = limiter(() => {
      calls++;
      return fail ? Promise.reject(new Error("down")) : Promise.resolve([1, 59]);
    });
    expect(await limit.check("ip")).toEqual(FAILED_OPEN);
    fail = false;
    clock.now += REDIS_COOLDOWN_MS - 1;
    expect(await limit.check("ip")).toEqual(FAILED_OPEN);
    expect(calls).toBe(1);
    clock.now += 1;
    expect(await limit.check("ip")).toEqual({ allowed: true, remaining: 59 });
    expect(calls).toBe(2);
  });

  it("warns at most once a minute", async () => {
    const limit = limiter(() => Promise.reject(new Error("down")));
    for (let t = 0; t < WARN_EVERY_MS; t += REDIS_COOLDOWN_MS) {
      await limit.check("ip");
      clock.now += REDIS_COOLDOWN_MS;
    }
    expect(warnings).toHaveLength(1);
    await limit.check("ip"); // a minute after the first warning
    expect(warnings).toHaveLength(2);
  });

  it("still allows when the warning itself throws", async () => {
    const limit = new RedisRateLimiter({
      run: () => Promise.reject(new Error("down")),
      limit: 60,
      windowMs: 60_000,
      warn: () => {
        throw new Error("no logger");
      },
    });
    expect(await limit.check("ip")).toEqual(FAILED_OPEN);
  });
});
