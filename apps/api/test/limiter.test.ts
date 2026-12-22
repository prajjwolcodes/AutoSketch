// Which rate limiter the proxy uses, from the environment (spec 04 §4 "Abuse limits").
import { describe, expect, it } from "vitest";
import { limiterFromEnv, redisCredentials } from "../lib/limiter";
import type { ScriptRunner } from "../lib/redis-rate-limit";

const URL_A = "https://a.upstash.io";
const URL_B = "https://b.upstash.io";

describe("redisCredentials", () => {
  it("uses Vercel's integration variables", () => {
    expect(redisCredentials({ KV_REST_API_URL: URL_A, KV_REST_API_TOKEN: "kv" })).toEqual({
      url: URL_A,
      token: "kv",
    });
  });

  it("prefers UPSTASH_REDIS_REST_* when both pairs are set", () => {
    const env = {
      KV_REST_API_URL: URL_A,
      KV_REST_API_TOKEN: "kv",
      UPSTASH_REDIS_REST_URL: URL_B,
      UPSTASH_REDIS_REST_TOKEN: "up",
    };
    expect(redisCredentials(env)).toEqual({ url: URL_B, token: "up" });
  });

  it("uses a pair only whole, never mixing pairs or using the read-only token", () => {
    expect(
      redisCredentials({
        UPSTASH_REDIS_REST_URL: URL_B,
        KV_REST_API_URL: URL_A,
        KV_REST_API_TOKEN: "kv",
      }),
    ).toEqual({ url: URL_A, token: "kv" });
    expect(redisCredentials({ UPSTASH_REDIS_REST_URL: URL_B, KV_REST_API_TOKEN: "kv" })).toBe(
      undefined,
    );
    expect(
      redisCredentials({ KV_REST_API_URL: URL_A, KV_REST_API_READ_ONLY_TOKEN: "ro" }),
    ).toBeUndefined();
  });

  it("trims, and treats blank values as unset", () => {
    expect(redisCredentials({ KV_REST_API_URL: ` ${URL_A}\n`, KV_REST_API_TOKEN: " kv " })).toEqual(
      { url: URL_A, token: "kv" },
    );
    expect(redisCredentials({ KV_REST_API_URL: URL_A, KV_REST_API_TOKEN: "  " })).toBeUndefined();
    expect(redisCredentials({})).toBeUndefined();
  });
});

describe("limiterFromEnv", () => {
  it("counts in Redis when it is configured", async () => {
    const made: string[][] = [];
    const calls: string[][] = [];
    const runner = (url: string, token: string): ScriptRunner => {
      made.push([url, token]);
      return (keys) => {
        calls.push(keys);
        return Promise.resolve([0, 30_000]);
      };
    };
    const warnings: string[] = [];
    const limiter = limiterFromEnv({
      env: { KV_REST_API_URL: URL_A, KV_REST_API_TOKEN: "kv" },
      runner,
      warn: (message) => warnings.push(message),
    });
    expect(made).toEqual([[URL_A, "kv"]]);
    expect(await limiter.check("1.2.3.4")).toEqual({ allowed: false, retryAfterSeconds: 30 });
    expect(calls).toEqual([["autosketch:rl:1.2.3.4"]]);
    expect(warnings).toEqual([]);
  });

  it("passes its warn to the Redis limiter", async () => {
    const warnings: string[] = [];
    const limiter = limiterFromEnv({
      env: { KV_REST_API_URL: URL_A, KV_REST_API_TOKEN: "kv" },
      runner: () => () => Promise.reject(new Error("down")),
      warn: (message) => warnings.push(message),
    });
    expect(await limiter.check("ip")).toEqual({ allowed: true, failedOpen: true });
    expect(warnings).toHaveLength(1);
  });

  it("counts 60 a minute in memory when Redis isn't configured, saying so once", async () => {
    const warnings: string[] = [];
    const limiter = limiterFromEnv({
      env: {},
      runner: () => {
        throw new Error("Redis must not be used");
      },
      warn: (message) => warnings.push(message),
    });
    expect(warnings).toEqual([]); // not at start-up (`next build` imports the proxy)
    for (let i = 1; i <= 60; i++) {
      expect(await limiter.check("ip")).toEqual({ allowed: true, remaining: 60 - i });
    }
    expect((await limiter.check("ip")).allowed).toBe(false);
    expect(warnings).toEqual([
      "AutoSketch rate limit: no Redis configured (KV_REST_API_URL and KV_REST_API_TOKEN), " +
        "counting in this instance's memory only",
    ]);
  });
});
