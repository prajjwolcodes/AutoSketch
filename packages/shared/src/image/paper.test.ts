// See-through parts, plain backgrounds and dark ones (spec 09 §4, steps 2–4).
import { describe, expect, it } from "vitest";
import { onPaper, type Raster } from "./paper";

type Pixel = readonly [red: number, green: number, blue: number, alpha: number];
const SIDE = 20;

function raster(pixel: (x: number, y: number) => Pixel): Raster {
  const data = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) data.set(pixel(x, y), (y * SIDE + x) * 4);
  }
  return { width: SIDE, height: SIDE, data };
}
/** Red, green and blue of pixel (x, y) on paper, rounded. */
function at(image: Raster, x: number, y: number): number[] {
  return onPaper(image).map((plane) => Math.round(plane[y * SIDE + x]!));
}
const inBox = (x: number, y: number) => x >= 6 && x < 14 && y >= 6 && y < 14;
const box = (inside: Pixel, outside: Pixel) => raster((x, y) => (inBox(x, y) ? inside : outside));

const CLEAR: Pixel = [0, 0, 0, 0];

describe("see-through parts", () => {
  it("become white paper, also half see-through ones", () => {
    expect(at(box([200, 30, 30, 255], CLEAR), 0, 0)).toEqual([255, 255, 255]);
    expect(at(box([200, 30, 30, 255], CLEAR), 10, 10)).toEqual([200, 30, 30]);
    const [red, green] = at(box([100, 0, 0, 128], CLEAR), 10, 10);
    expect(red).toBeCloseTo((100 * 128 + 255 * 127) / 255, -0.5);
    expect(green).toBeCloseTo((255 * 127) / 255, -0.5);
  });

  it("become black paper under a nearly white drawing, which is then turned into its negative", () => {
    const image = box([250, 245, 240, 255], CLEAR);
    expect(at(image, 0, 0)).toEqual([255, 255, 255]); // the negative of black
    expect(at(image, 10, 10)).toEqual([5, 10, 15]);
    // Light grey is dark enough for white paper.
    expect(at(box([190, 190, 190, 255], CLEAR), 10, 10)).toEqual([190, 190, 190]);
  });

  it("a few of them are only soft edges: the background still counts", () => {
    // 4 of 400 pixels, 1%.
    const image = raster((x, y) =>
      y === 0 && x < 4 ? CLEAR : inBox(x, y) ? [250, 250, 250, 255] : [20, 20, 20, 255],
    );
    expect(at(image, 10, 10)).toEqual([5, 5, 5]); // a dark background: the negative
  });
});

describe("a plain background", () => {
  it("gets its mean color, up to the drawing", () => {
    const image = raster((x, y) =>
      inBox(x, y) ? [60, 60, 60, 255] : [(x + y) % 2 === 0 ? 220 : 230, 200, 200, 255],
    );
    const [red] = onPaper(image);
    const outside = red.filter((_, i) => !inBox(i % SIDE, Math.floor(i / SIDE)));
    expect(new Set(outside).size).toBe(1);
    expect(outside[0]).toBeCloseTo(225, 0);
    expect(at(image, 10, 10)).toEqual([60, 60, 60]);
  });

  it("only what is connected to the border: the same color inside the drawing stays as it is", () => {
    const image = raster((x, y) => {
      if (x === 10 && y === 10) return [228, 228, 228, 255]; // near the background's color
      return inBox(x, y) ? [60, 60, 60, 255] : [220, 220, 220, 255];
    });
    expect(at(image, 10, 10)).toEqual([228, 228, 228]);
    expect(at(image, 2, 2)).toEqual([220, 220, 220]);
  });

  it.each<[string, (x: number, y: number) => boolean]>([
    ["above", (x, y) => y === 5 && x > 5 && x < 14],
    ["below", (x, y) => y === 14 && x > 5 && x < 14],
    ["the left", (x, y) => x === 5 && y > 5 && y < 14],
    ["the right", (x, y) => x === 14 && y > 5 && y < 14],
  ])("comes in through an opening from %s", (_, isOpening) => {
    const image = raster((x, y) => {
      const onWall =
        x >= 5 && x <= 14 && y >= 5 && y <= 14 && !(x > 5 && x < 14 && y > 5 && y < 14);
      if (onWall && !isOpening(x, y)) return [60, 60, 60, 255];
      return x === 9 && y === 9 ? [228, 228, 228, 255] : [220, 220, 220, 255];
    });
    expect(at(image, 9, 9)).toEqual(at(image, 1, 1)); // the background's flat color now
  });

  it("up to 24 steps from the border's median color, in each color", () => {
    const [near, far] = [24, 25].map((step) =>
      raster((x, y) => (x === 1 && y === 1 ? [200, 200 - step, 200, 255] : [200, 200, 200, 255])),
    );
    expect(at(near!, 1, 1)).toEqual(at(near!, 5, 5));
    expect(at(far!, 1, 1)).toEqual([200, 175, 200]);
  });

  it("needs three quarters of the border in one color", () => {
    // The border has 76 pixels, and its corners count twice: 80.
    const dark = (count: number) =>
      raster((x, y) => {
        const place = y === 0 ? x : x === SIDE - 1 ? SIDE - 1 + y : Infinity;
        if (place > 0 && place <= count) return [120, 120, 120, 255];
        return [210 + ((x + y) % 2) * 10, 215, 215, 255];
      });
    const flat = (image: Raster) => new Set([at(image, 5, 5)[0], at(image, 5, 6)[0]]).size === 1;
    expect(flat(dark(18))).toBe(true);
    expect(flat(dark(24))).toBe(false);
  });
});

describe("a dark background", () => {
  it("turns the image into its negative; a mid-grey one doesn't", () => {
    expect(at(box([255, 220, 40, 255], [30, 40, 50, 255]), 10, 10)).toEqual([0, 35, 215]);
    expect(at(box([255, 220, 40, 255], [30, 40, 50, 255]), 1, 1)).toEqual([225, 215, 205]);
    expect(at(box([255, 220, 40, 255], [101, 101, 101, 255]), 10, 10)).toEqual([255, 220, 40]);
  });

  it("dark goes by brightness: a strong blue counts, a strong green doesn't", () => {
    expect(at(box([255, 255, 255, 255], [0, 0, 255, 255]), 1, 1)).toEqual([255, 255, 0]);
    expect(at(box([255, 255, 255, 255], [0, 255, 0, 255]), 1, 1)).toEqual([0, 255, 0]);
  });
});

it("leaves the image as it was", () => {
  const image = box([250, 245, 240, 255], CLEAR);
  const before = Array.from(image.data);
  onPaper(image);
  expect(Array.from(image.data)).toEqual(before);
});
