import { describe, expect, it } from "vitest";
import { autoBrush, resolveBrush } from "./brush";

describe("autoBrush", () => {
  it("is 4 below 600 px wide, else 10", () => {
    expect([0, 300, 599].map(autoBrush)).toEqual([4, 4, 4]);
    expect([600, 800, 1600].map(autoBrush)).toEqual([10, 10, 10]);
  });
});

describe("resolveBrush", () => {
  it("uses the user's preset when there is one", () => {
    expect(resolveBrush(40, 300)).toBe(40);
    expect(resolveBrush(4, 800)).toBe(4);
    expect(resolveBrush("auto", 800)).toBe(10);
    expect(resolveBrush("auto", 500)).toBe(4);
  });
});
