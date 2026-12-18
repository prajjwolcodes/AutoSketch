import { describe, expect, it } from "vitest";
import { clientIp, RateLimiter } from "../lib/rate-limit";

/** A limiter of `limit` per 60 s on a clock the test moves by hand. */
function setup(limit = 60) {
  const clock = { now: 1_000_000 };
  const limiter = new RateLimiter({ limit, windowMs: 60_000, now: () => clock.now });
  return { clock, limiter };
}

describe("RateLimiter", () => {
  it("allows `limit` requests, then rejects with the seconds until a slot frees up", () => {
    const { clock, limiter } = setup();
    for (let i = 1; i <= 60; i++) {
      expect(limiter.check("1.2.3.4")).toEqual({ allowed: true, remaining: 60 - i });
    }
    expect(limiter.check("1.2.3.4")).toEqual({ allowed: false, retryAfterSeconds: 60 });
    clock.now += 20_500;
    expect(limiter.check("1.2.3.4")).toEqual({ allowed: false, retryAfterSeconds: 40 });
  });

  it("uses a sliding window: each slot frees up 60 s after its own request", () => {
    const { clock, limiter } = setup(3);
    limiter.check("ip"); // t = 0
    clock.now += 10_000;
    limiter.check("ip"); // t = 10 s
    limiter.check("ip");
    expect(limiter.check("ip").allowed).toBe(false);
    clock.now += 50_000; // t = 60 s: the first request leaves the window
    expect(limiter.check("ip")).toEqual({ allowed: true, remaining: 0 });
    expect(limiter.check("ip")).toEqual({ allowed: false, retryAfterSeconds: 10 });
  });

  it("does not count rejected requests", () => {
    const { clock, limiter } = setup(2);
    limiter.check("ip"); // t = 0
    limiter.check("ip");
    clock.now += 30_000;
    for (let i = 0; i < 100; i++) expect(limiter.check("ip").allowed).toBe(false); // t = 30 s
    clock.now += 30_000; // t = 60 s: the two counted requests leave; rejected ones never counted
    expect(limiter.check("ip")).toEqual({ allowed: true, remaining: 1 });
  });

  it("counts each key separately", () => {
    const { limiter } = setup(1);
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    expect(limiter.check("b").allowed).toBe(true);
  });

  it("forgets idle keys so memory doesn't grow with every IP seen", () => {
    const { clock, limiter } = setup();
    for (let i = 0; i < 999; i++) limiter.check(`ip-${i}`);
    expect(limiter.size).toBe(999);
    clock.now += 60_000;
    limiter.check("late"); // the 1000th check sweeps
    expect(limiter.size).toBe(1);
  });
});

describe("clientIp", () => {
  it("prefers x-real-ip, then the first x-forwarded-for entry", () => {
    expect(clientIp(new Headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe(
      "1.1.1.1",
    );
    expect(clientIp(new Headers({ "x-forwarded-for": " 3.3.3.3 , 10.0.0.1" }))).toBe("3.3.3.3");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
