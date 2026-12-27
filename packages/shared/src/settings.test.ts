import { describe, expect, expectTypeOf, it } from "vitest";
import { DETAIL_LEVELS } from "./image/levels";
import type { BrushSize } from "./messages";
import {
  BRUSH_SIZE_VALUES,
  DEFAULT_SETTINGS,
  IMAGE_DETAIL_VALUES,
  sanitizeSettings,
} from "./settings";

describe("sanitizeSettings", () => {
  it("gives the defaults of spec 01 for nothing stored", () => {
    for (const raw of [undefined, null, "on", 1, []]) {
      expect(sanitizeSettings(raw)).toEqual({
        enabled: false,
        drawingStyle: "rich",
        speed: "fast",
        brush: "auto",
        startDelayMs: [1000, 2500],
        stopWhenUserDraws: true,
        imageDetail: "medium",
      });
    }
  });

  it("keeps valid values", () => {
    const settings = {
      enabled: true,
      drawingStyle: "simple",
      speed: "natural",
      brush: 32,
      startDelayMs: [0, 4000],
      stopWhenUserDraws: false,
      imageDetail: "high",
    } as const;
    expect(sanitizeSettings(settings)).toEqual(settings);
    expect(sanitizeSettings({ ...settings, imageDetail: "low" }).imageDetail).toBe("low");
  });

  it("a drawing style that is missing or isn't one becomes rich", () => {
    // Also for the settings of 0.3.0 and older, which don't have it.
    expect(sanitizeSettings({ enabled: true, speed: "natural" }).drawingStyle).toBe("rich");
    for (const drawingStyle of ["RICH", "", true, null, ["simple"]]) {
      expect(sanitizeSettings({ drawingStyle }).drawingStyle).toBe("rich");
    }
  });

  it("an image detail that is missing or isn't a level becomes medium", () => {
    expect(sanitizeSettings({ enabled: true }).imageDetail).toBe("medium");
    for (const imageDetail of ["LOW", "max", "", 2, null, ["low"], "toString"]) {
      expect(sanitizeSettings({ imageDetail }).imageDetail).toBe("medium");
    }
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

  it("IMAGE_DETAIL_VALUES lists every level, least detail first", () => {
    expect(IMAGE_DETAIL_VALUES).toEqual(Object.keys(DETAIL_LEVELS));
    const lines = IMAGE_DETAIL_VALUES.map((detail) => DETAIL_LEVELS[detail].maxLines);
    expect(lines).toEqual([...lines].sort((a, b) => a - b));
  });
});
