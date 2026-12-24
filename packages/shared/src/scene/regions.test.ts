import { describe, expect, it } from "vitest";
import { blankCanvas, drawStroke, type GameCanvas } from "./game-canvas";
import { COLOURS } from "./palette";
import { regionsOf } from "./regions";

const box = (canvas: GameCanvas, x: number, y: number, width: number, height: number) => {
  const [right, bottom] = [x + width - 1, y + height - 1];
  const corners = [
    { x, y },
    { x: right, y },
    { x: right, y: bottom },
    { x, y: bottom },
    { x, y },
  ];
  drawStroke(canvas, corners, 4, COLOURS.Black);
};

describe("regionsOf", () => {
  const canvas = blankCanvas(100, 60);
  box(canvas, 5, 5, 30, 20);
  box(canvas, 50, 5, 40, 50);
  const { regions, at } = regionsOf(canvas, COLOURS.White);

  it("lists the areas between the lines, largest first, and says which are closed", () => {
    expect(regions.map(({ open, area }) => [open, area])).toEqual([
      [true, 100 * 60 - 32 * 22 - 42 * 52],
      [false, 36 * 46],
      [false, 26 * 16],
    ]);
    expect(regions[1]).toMatchObject({ minX: 52, maxX: 87, minY: 7, maxY: 52 });
  });

  it("gives the pixel farthest from any line, and how far that is", () => {
    expect(regions[2]).toMatchObject({ depth: 8 });
    const { point } = regions[2]!;
    expect(point.y).toBeGreaterThanOrEqual(14);
    expect(point.y).toBeLessThanOrEqual(15);
  });

  it("says for each pixel which area it is in", () => {
    expect(at[0]).toBe(0);
    expect(at[30 * 100 + 70]).toBe(1);
    expect(at[15 * 100 + 20]).toBe(2);
    expect(at[5 * 100 + 5], "a line").toBe(-1);
  });

  it("keeps areas apart that touch only at a corner, the first from the top left leading", () => {
    const small = blankCanvas(2, 2);
    small.data.fill(0, 4, 12);
    const found = regionsOf(small, COLOURS.White);
    expect(found.regions.map(({ area, point }) => [area, point])).toEqual([
      [1, { x: 0, y: 0 }],
      [1, { x: 1, y: 1 }],
    ]);
    expect([...found.at]).toEqual([0, -1, -1, 1]);
  });

  it("finds areas of another colour, and none where there are none", () => {
    expect(regionsOf(canvas, COLOURS.Black).regions).toHaveLength(2);
    expect(regionsOf(canvas, COLOURS.Red).regions).toEqual([]);
  });
});
