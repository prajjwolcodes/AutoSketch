import { describe, expect, expectTypeOf, it } from "vitest";
import type { BrushSize } from "./messages";
import { BRUSH_SIZE_VALUES, DEFAULT_SETTINGS, sanitizeSettings } from "./settings";

describe("sanitizeSettings", () => {
  it("gives the defaults of spec 01 for nothing stored", () => {
    for (const raw of [undefined, null, "on", 1, []]) {
      expect(sanitizeSettings(raw)).toEqual({
        enabled: false,
        speed: "fast",
        brush: "auto",
        startDelayMs: [1000, 2500],
        stopWhenUserDraws: true,
      });
    }
  });

  it("keeps valid values", () => {
    const settings = {
      enabled: true,
      speed: "natural",
      brush: 32,
      startDelayMs: [0, 4000],
      stopWhenUserDraws: false,
    } as const;
    expect(sanitizeSettings(settings)).toEqual(settings);
  });

  it("replaces each invalid field by its default and keeps the rest", () => {
    expect(
      sanitizeSettings({
        enabled: "yes",
        speed: "slow",
        brush: 12,
        startDelayMs: [3000, 1000],
        extra: 1,
      }),
    ).toEqual({ ...DEFAULT_SETTINGS, startDelayMs: [1000, 2500] });
    expect(sanitizeSettings({ enabled: true, brush: "40" })).toMatchObject({
      enabled: true,
      brush: "auto",
    });
    for (const startDelayMs of [
      [1],
      [-1, 5],
      [0, 60_001],
      ["0", 5],
      [Number.NaN, 5],
      "1000-2500",
    ]) {
      expect(sanitizeSettings({ startDelayMs }).startDelayMs).toEqual([1000, 2500]);
    }
    expect(sanitizeSettings({ startDelayMs: [0, 60_000] }).startDelayMs).toEqual([0, 60_000]);
  });

  it("returns a fresh object: the defaults can't be changed through it", () => {
    const settings = sanitizeSettings(undefined);
    settings.startDelayMs[0] = 5;
    expect(DEFAULT_SETTINGS.startDelayMs).toEqual([1000, 2500]);
  });

  it("BRUSH_SIZE_VALUES lists every BrushSize", () => {
    expectTypeOf<(typeof BRUSH_SIZE_VALUES)[number]>().toEqualTypeOf<BrushSize>();
    expect(BRUSH_SIZE_VALUES).toEqual([4, 10, 20, 32, 40]);
  });
});
