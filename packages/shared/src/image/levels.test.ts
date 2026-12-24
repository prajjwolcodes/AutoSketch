import { describe, expect, it } from "vitest";
import { smallCopySize } from "./levels";

describe("smallCopySize (spec 09 §4, step 1)", () => {
  it("gives the longer side the level's size, and keeps the shape", () => {
    expect(smallCopySize(4000, 3000, "low")).toEqual({ width: 128, height: 96 });
    expect(smallCopySize(4000, 3000, "medium")).toEqual({ width: 240, height: 180 });
    expect(smallCopySize(3000, 4000, "high")).toEqual({ width: 240, height: 320 });
  });

  it("never enlarges an image beyond its own size or 128 px", () => {
    expect(smallCopySize(200, 100, "high")).toEqual({ width: 200, height: 100 });
    expect(smallCopySize(48, 48, "high")).toEqual({ width: 128, height: 128 });
    expect(smallCopySize(48, 24, "low")).toEqual({ width: 128, height: 64 });
    expect(smallCopySize(128, 128, "medium")).toEqual({ width: 128, height: 128 });
  });

  it("always gives an SVG the level's size", () => {
    expect(smallCopySize(24, 24, "high", { scalable: true })).toEqual({ width: 320, height: 320 });
    expect(smallCopySize(2000, 1000, "medium", { scalable: true })).toEqual({
      width: 240,
      height: 120,
    });
  });

  it("is at least 1 px each way", () => {
    expect(smallCopySize(5000, 2, "medium")).toEqual({ width: 240, height: 1 });
    expect(smallCopySize(1, 1, "low")).toEqual({ width: 128, height: 128 });
  });
});
