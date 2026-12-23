// proxy.ts's logic: CORS from ALLOWED_ORIGINS and the per-IP rate limit (spec 04 §4).
import type { ApiError } from "@autosketch/shared";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import RedisMock from "ioredis-mock";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGuard } from "../lib/guard";
import { RateLimiter } from "../lib/rate-limit";
import { RedisRateLimiter, SLIDING_LOG_SCRIPT } from "../lib/redis-rate-limit";
import { config } from "../proxy";

const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const OTHER = "chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba";

/** A guard on a hand-moved clock. `origins` is ALLOWED_ORIGINS; pass `undefined` for unset. */
function setup(options: { origins?: string | undefined; limit?: number } = {}) {
  const origins = "origins" in options ? options.origins : `${EXTENSION}, https://example.test`;
  const limit = options.limit ?? 60;
  const clock = { now: 0 };
  const limiter = new RateLimiter({ limit, windowMs: 60_000, now: () => clock.now });
  const guard = createGuard({ limiter, allowedOrigins: () => origins });
  return { clock, guard };
}

const request = (headers: Record<string, string> = {}, method = "GET") =>
  new NextRequest("https://api.test/api/v1/drawing?word=cat", {
    method,
    headers: { "x-real-ip": "1.2.3.4", ...headers },
  });

/** NextResponse.next() marks a response that continues to the route. */
const passesThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("proxy config", () => {
  it("runs on /api/* only, not on the static data files", () => {
    for (const url of ["/api/v1/drawing", "/api/v1/resolve", "/api/v1/categories", "/api/health"]) {
      expect(unstable_doesMiddlewareMatch({ config, url }), url).toBe(true);
    }
    for (const url of ["/data/cat.json", "/", "/favicon.ico"]) {
      expect(unstable_doesMiddlewareMatch({ config, url }), url).toBe(false);
    }
  });
});

describe("proxy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("limits with what the environment sets up: memory when no Redis is configured", async () => {
    for (const name of [
      "KV_REST_API_URL",
      "KV_REST_API_TOKEN",
      "UPSTASH_REDIS_REST_URL",
      "UPSTASH_REDIS_REST_TOKEN",
    ]) {
      vi.stubEnv(name, "");
    }
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.resetModules();
    const { proxy } = await import("../proxy");
    for (let i = 0; i < 60; i++) expect(passesThrough(await proxy(request()))).toBe(true);
    expect((await proxy(request())).status).toBe(429);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain("no Redis configured");
  });
});

describe("CORS", () => {
  it("lets an allowed origin read the response", async () => {
    const response = await setup().guard(request({ origin: EXTENSION }));
    expect(passesThrough(response)).toBe(true);
    expect(response.headers.get("access-control-allow-origin")).toBe(EXTENSION);
    expect(response.headers.get("access-control-expose-headers")).toBe("Retry-After");
    expect(response.headers.get("vary")).toBe("Origin");
  });

  it("parses ALLOWED_ORIGINS as a comma-separated list", async () => {
    const response = await setup().guard(request({ origin: "https://example.test" }));
    expect(response.headers.get("access-control-allow-origin")).toBe("https://example.test");
  });

  it("still serves other origins and requests without one, but without CORS headers", async () => {
    const cases: Record<string, string>[] = [{ origin: OTHER }, {}];
    for (const headers of cases) {
      const response = await setup().guard(request(headers));
      expect(passesThrough(response)).toBe(true);
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(response.headers.get("vary")).toBe("Origin");
    }
  });

  it("allows no origin when ALLOWED_ORIGINS is unset", async () => {
    const response = await setup({ origins: undefined }).guard(request({ origin: EXTENSION }));
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("answers preflights with 204, allowing GET only for allowed origins", async () => {
    const allowed = await setup().guard(request({ origin: EXTENSION }, "OPTIONS"));
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(EXTENSION);
    expect(allowed.headers.get("access-control-allow-methods")).toBe("GET");
    expect(allowed.headers.get("access-control-max-age")).toBe("86400");

    const other = await setup().guard(request({ origin: OTHER }, "OPTIONS"));
    expect(other.status).toBe(204);
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
    expect(other.headers.get("access-control-allow-methods")).toBeNull();
  });
});

describe("rate limit", () => {
  it("allows 60 requests a minute per IP, then answers 429 with Retry-After", async () => {
    const { clock, guard } = setup();
    for (let i = 0; i < 60; i++) expect(passesThrough(await guard(request()))).toBe(true);
    const limited = await guard(request({ origin: EXTENSION }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(limited.headers.get("cache-control")).toBe("no-store");
    expect(limited.headers.get("access-control-allow-origin")).toBe(EXTENSION);
    expect((await limited.json()) as ApiError).toEqual({ error: "rate-limited" });

    clock.now = 45_000;
    expect((await guard(request())).headers.get("retry-after")).toBe("15");
    clock.now = 60_000;
    expect(passesThrough(await guard(request()))).toBe(true);
  });

  it("limits each IP separately", async () => {
    const { guard } = setup({ limit: 1 });
    expect((await guard(request({ "x-real-ip": "1.1.1.1" }))).status).not.toBe(429);
    expect((await guard(request({ "x-real-ip": "1.1.1.1" }))).status).toBe(429);
    expect((await guard(request({ "x-real-ip": "2.2.2.2" }))).status).not.toBe(429);
  });

  it("does not count preflights", async () => {
    const { guard } = setup({ limit: 1 });
    for (let i = 0; i < 5; i++) await guard(request({ origin: EXTENSION }, "OPTIONS"));
    expect(passesThrough(await guard(request()))).toBe(true);
  });
});

describe("rate limit in Redis", () => {
  /** The guard over the Redis limiter, on a clock moved by hand. */
  function redisGuard(run: ConstructorParameters<typeof RedisRateLimiter>[0]["run"]) {
    const clock = { now: 1_766_400_000_000 };
    const limiter = new RedisRateLimiter({
      run,
      limit: 60,
      windowMs: 60_000,
      now: () => clock.now,
      prefix: `autosketch:rl:guard:${crypto.randomUUID()}:`,
      warn: () => {},
    });
    return { clock, guard: createGuard({ limiter, allowedOrigins: () => EXTENSION }) };
  }

  it("answers 429 from the shared count, with Retry-After", async () => {
    const redis = new RedisMock();
    const { clock, guard } = redisGuard((keys, args) =>
      redis.eval(SLIDING_LOG_SCRIPT, keys.length, ...keys, ...args),
    );
    for (let i = 0; i < 60; i++) expect(passesThrough(await guard(request()))).toBe(true);
    const limited = await guard(request({ origin: EXTENSION }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(limited.headers.get("access-control-allow-origin")).toBe(EXTENSION);
    clock.now += 60_000;
    expect(passesThrough(await guard(request()))).toBe(true);
  });

  it("lets requests through when Redis is down (fail open)", async () => {
    const { guard } = redisGuard(() => Promise.reject(new Error("down")));
    for (let i = 0; i < 100; i++) {
      const response = await guard(request({ origin: EXTENSION }));
      expect(passesThrough(response)).toBe(true);
      expect(response.headers.get("access-control-allow-origin")).toBe(EXTENSION);
    }
  });
});
