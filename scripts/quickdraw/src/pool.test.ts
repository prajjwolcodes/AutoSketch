import { describe, expect, it } from "vitest";
import { mapPool } from "./pool";

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("mapPool", () => {
  it("keeps input order and never runs more than `concurrency` at once", async () => {
    let running = 0;
    let peak = 0;
    const items = Array.from({ length: 20 }, (_, i) => i);
    const results = await mapPool(items, 4, async (item) => {
      running++;
      peak = Math.max(peak, running);
      await tick((item * 7) % 5); // finish out of order
      running--;
      return item * 10;
    });
    expect(results).toEqual(items.map((i) => i * 10));
    expect(peak).toBe(4);
  });

  it("handles fewer items than workers, and no items", async () => {
    expect(await mapPool([1, 2], 8, async (x) => x + 1)).toEqual([2, 3]);
    expect(await mapPool([], 4, async (x) => x)).toEqual([]);
  });

  it("rejects a non-positive concurrency", async () => {
    await expect(mapPool([1], 0, async (x) => x)).rejects.toThrow(RangeError);
  });
});
