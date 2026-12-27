// Which data the API has now (docs/specs/01-architecture.md): the health check that the background's
// caches are keyed on, with a fake fetch.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDataVersion,
  VERSION_FRESH_MS,
  VERSION_TIMEOUT_MS,
} from "../src/background/data-version";

const BASE = "https://api.test";
const HEALTH = { ok: true, dataHash: "d1", iconsHash: "i1", scenesHash: "s1" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let clock: number;
let health: () => Promise<Response>;
const fetch = vi.fn<typeof globalThis.fetch>(() => health());
const version = (timeoutMs?: number) =>
  createDataVersion({
    base: BASE,
    fetch,
    now: () => clock,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });

beforeEach(() => {
  clock = 1_000_000;
  health = async () => json(HEALTH);
  fetch.mockClear();
});

describe("createDataVersion", () => {
  it("is the hashes of the drawings, the icons and the scenes", async () => {
    expect(await version().current()).toBe("d1,i1,s1");
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${BASE}/api/health`);
    expect(init?.cache).toBe("no-store");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    for (const changed of [{ dataHash: "x" }, { iconsHash: "x" }, { scenesHash: "x" }]) {
      health = async () => json({ ...HEALTH, ...changed });
      expect(await version().current()).not.toBe("d1,i1,s1");
    }
  });

  it("works with an API from before M11, which has no scenes", async () => {
    health = async () => json({ ok: true, dataHash: "d1", iconsHash: "i1" });
    expect(await version().current()).toBe("d1,i1");
  });

  it("asks once for requests at the same time, and again when the answer is old", async () => {
    const data = version();
    await Promise.all([data.current(), data.current()]);
    clock += VERSION_FRESH_MS - 1;
    await data.current();
    expect(fetch).toHaveBeenCalledTimes(1);
    clock += 1;
    health = async () => json({ ...HEALTH, dataHash: "d2" });
    expect(await data.current()).toBe("d2,i1,s1");
    expect(fetch).toHaveBeenCalledTimes(2);
    clock -= 3_600_000; // the computer's clock was set back
    await data.current();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["no network", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["HTTP 503", async () => new Response("down", { status: 503 })],
    ["HTTP 429", async () => json({ error: "rate-limited" }, 429)],
    ["not JSON", async () => new Response("<html>")],
    ["no hashes", async () => json({ ok: true })],
  ])("%s: null, which says nothing about the data", async (_, answer) => {
    health = answer;
    expect(await version().current()).toBeNull();
  });

  it("doesn't wait long for an answer", async () => {
    expect(VERSION_TIMEOUT_MS).toBe(3_000);
    fetch.mockImplementationOnce(
      (_, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const started = Date.now();
    expect(await version(50).current()).toBeNull();
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
