import { describe, expect, it } from "vitest";
import { isBlankCanvas, NEAR_WHITE, parseClockSeconds } from "./canvas";

function white(width: number, height: number): Uint8ClampedArray {
  return new Uint8ClampedArray(width * height * 4).fill(255);
}

describe("isBlankCanvas", () => {
  it("is true for an all-white canvas", () => {
    expect(isBlankCanvas(white(800, 600), 800, 600)).toBe(true);
    expect(isBlankCanvas(white(1, 1), 1, 1)).toBe(true);
  });

  it("is false for a patch that isn't pure white in any one channel", () => {
    expect(isBlankCanvas(new Uint8ClampedArray(800 * 600 * 4), 800, 600)).toBe(false); // all clear
    for (const channel of [0, 1, 2, 3]) {
      const pixels = white(800, 600);
      // A single pixel may fall between samples; a 20×20 patch can't.
      for (let y = 290; y < 310; y++) {
        for (let x = 390; x < 410; x++) pixels[(y * 800 + x) * 4 + channel] = 254;
      }
      expect(isBlankCanvas(pixels, 800, 600)).toBe(false);
    }
  });

  it("samples about 2,000 pixels spread over the whole canvas", () => {
    let reads = 0;
    const pixels = new Proxy(white(800, 600), {
      get(target, key) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key) as unknown;
      },
    });
    expect(isBlankCanvas(pixels, 800, 600)).toBe(true);
    expect(reads / 4).toBeGreaterThan(1_800);
    expect(reads / 4).toBeLessThan(2_200);
    // A mark in each corner region is seen.
    for (const [x, y] of [
      [5, 5],
      [790, 5],
      [5, 590],
      [790, 590],
    ] as const) {
      const marked = white(800, 600);
      for (let dy = 0; dy < 10; dy++) {
        for (let dx = 0; dx < 10; dx++) marked[((y + dy) * 800 + x + dx) * 4] = 0;
      }
      expect(isBlankCanvas(marked, 800, 600)).toBe(false);
    }
  });

  it("whiteFrom: near-white noise counts as blank, a real mark doesn't", () => {
    const noisy = white(800, 600).map((_, i) => 250 + (i % 6));
    expect(isBlankCanvas(noisy, 800, 600)).toBe(false);
    expect(isBlankCanvas(noisy, 800, 600, { whiteFrom: NEAR_WHITE })).toBe(true);
    for (let y = 290; y < 310; y++) {
      for (let x = 390; x < 410; x++) noisy[(y * 800 + x) * 4] = NEAR_WHITE - 1;
    }
    expect(isBlankCanvas(noisy, 800, 600, { whiteFrom: NEAR_WHITE })).toBe(false);
  });

  it("counts too little data or an empty canvas as not blank", () => {
    expect(isBlankCanvas(white(10, 10), 800, 600)).toBe(false);
    expect(isBlankCanvas(new Uint8ClampedArray(0), 0, 0)).toBe(false);
  });
});

describe("parseClockSeconds", () => {
  it("reads whole seconds and nothing else", () => {
    expect(parseClockSeconds("80")).toBe(80);
    expect(parseClockSeconds(" 9 ")).toBe(9);
    expect(parseClockSeconds("0")).toBe(0);
    for (const text of ["", "1:20", "-3", "7.5", "ten", null, undefined]) {
      expect(parseClockSeconds(text)).toBeNull();
    }
  });
});
