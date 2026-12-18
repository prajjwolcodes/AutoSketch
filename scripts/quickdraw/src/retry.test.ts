import { describe, expect, it } from "vitest";
import { backoff, withRetry } from "./retry";

/** A task failing `failures` times, then returning "ok"; and a sleep recording its waits. */
function setup(failures: number) {
  const calls = { attempts: 0, waits: [] as number[] };
  const task = async () => {
    calls.attempts++;
    if (calls.attempts <= failures) throw new Error(`attempt ${calls.attempts} failed`);
    return "ok";
  };
  const sleep = async (ms: number) => {
    calls.waits.push(ms);
  };
  return { calls, task, sleep };
}

describe("backoff", () => {
  it("doubles from 2 s", () => {
    expect([1, 2, 3].map(backoff)).toEqual([2000, 4000, 8000]);
  });
});

describe("withRetry", () => {
  it("returns the first success without waiting", async () => {
    const { calls, task, sleep } = setup(0);
    await expect(withRetry(task, { retries: 3, delayMs: backoff, sleep })).resolves.toBe("ok");
    expect(calls).toEqual({ attempts: 1, waits: [] });
  });

  it("retries with backoff until the task succeeds", async () => {
    const { calls, task, sleep } = setup(2);
    const retried: number[] = [];
    const result = withRetry(task, {
      retries: 3,
      delayMs: backoff,
      sleep,
      onRetry: (_error, retry) => retried.push(retry),
    });
    await expect(result).resolves.toBe("ok");
    expect(calls).toEqual({ attempts: 3, waits: [2000, 4000] });
    expect(retried).toEqual([1, 2]);
  });

  it("gives up after 3 retries (4 attempts) and rethrows the last error", async () => {
    const { calls, task, sleep } = setup(10);
    await expect(withRetry(task, { retries: 3, delayMs: backoff, sleep })).rejects.toThrow(
      "attempt 4 failed",
    );
    expect(calls).toEqual({ attempts: 4, waits: [2000, 4000, 8000] });
  });
});
