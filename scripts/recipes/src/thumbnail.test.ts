// The colour review's small pictures: the right colours, in a PNG that browsers read.
import { blankCanvas, COLOURS, paintArea, fillArea, type GameCanvas } from "@autosketch/shared";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { shrink, SHRINK, thumbnail } from "./thumbnail";

type Rgb = readonly [number, number, number];

/** A canvas whose blocks of `SHRINK`² pixels have these colours, one row for each list. */
function canvasOf(rows: readonly (readonly Rgb[])[]): GameCanvas {
  const canvas = blankCanvas((rows[0]?.length ?? 0) * SHRINK, rows.length * SHRINK);
  rows.forEach((row, y) =>
    row.forEach((colour, x) => {
      for (let i = 0; i < SHRINK ** 2; i++) set(canvas, x, y, i, colour);
    }),
  );
  return canvas;
}
/** Colours the `i`th pixel of a block. */
function set({ width, data }: GameCanvas, x: number, y: number, i: number, colour: Rgb) {
  const at = ((y * SHRINK + Math.floor(i / SHRINK)) * width + x * SHRINK + (i % SHRINK)) * 4;
  data.set(colour, at);
}
const hex = (colour: number) => colour.toString(16).padStart(6, "0");
const { Red, Green, Black } = COLOURS;

describe("shrink", () => {
  it("gives each block its colour, exactly", () => {
    const { width, height, pixels } = shrink(canvasOf([[Red, Green, Black]]));
    expect([width, height]).toEqual([3, 1]);
    const palette = [Red, Green, Black].map(([r, g, b]) => (r << 16) | (g << 8) | b);
    expect(pixels.map(hex)).toEqual(palette.map(hex));
  });

  it("gives a block with two colours the one that has more of it", () => {
    const canvas = canvasOf([[Red]]);
    for (let i = 0; i < 6; i++) set(canvas, 0, 0, i, Green);
    expect(shrink(canvas).pixels).toEqual(shrink(canvasOf([[Red]])).pixels);
    for (let i = 6; i < 9; i++) set(canvas, 0, 0, i, Green);
    expect(shrink(canvas).pixels).toEqual(shrink(canvasOf([[Green]])).pixels);
  });

  it("darkens a block by as much of it as a line covers, so thin lines stay visible", () => {
    const canvas = canvasOf([[[200, 100, 40]]]);
    for (let i = 0; i < 8; i++) set(canvas, 0, 0, i, Black);
    expect(shrink(canvas).pixels.map(hex)).toEqual([hex((100 << 16) | (50 << 8) | 20)]);
  });
});

describe("thumbnail", () => {
  const read = (canvas: GameCanvas) => {
    const { width, height, data } = PNG.sync.read(thumbnail(canvas));
    const pixels = [];
    for (let i = 0; i < width * height; i++) {
      pixels.push((data[i * 4]! << 16) | (data[i * 4 + 1]! << 8) | data[i * 4 + 2]!);
    }
    return { width, height, pixels };
  };

  it("is a PNG with the same pixels, for few colours and for many, and an odd width", () => {
    // Up to 16 colours take half a byte each, more a whole one.
    for (const count of [2, 16, 17, 60]) {
      const row = Array.from({ length: count }, (_, i): Rgb => [i * 4, 255 - i, 7]);
      const canvas = canvasOf([row, [...row].reverse()].map((line) => [...line, Red]));
      expect(read(canvas), `${count} colours`).toEqual(shrink(canvas));
    }
  });

  it("is small: a scene's worth of flat colour takes well under a kilobyte", () => {
    const canvas = blankCanvas(800, 600);
    paintArea(canvas, fillArea(canvas, { x: 1, y: 1 }, COLOURS.Skyblue)!, COLOURS.Skyblue);
    expect(thumbnail(canvas).length).toBeLessThan(600);
  });

  it("says so if the colours don't fit in a PNG's palette", () => {
    const row = Array.from({ length: 257 }, (_, i): Rgb => [i % 256, 1 + (i >> 8), 9]);
    expect(() => thumbnail(canvasOf([row]))).toThrow("257 colours");
  });
});
