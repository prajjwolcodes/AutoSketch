import { describe, expect, it } from "vitest";
import type { Point } from "../drawing";
import type { BrushSize } from "../messages";
import {
  blankCanvas,
  copyCanvas,
  drawStroke,
  fillArea,
  paintArea,
  type GameCanvas,
} from "./game-canvas";
import { COLOUR_NAMES, COLOURS, isColourName, type Rgb } from "./palette";

const at = ({ width, data }: GameCanvas, x: number, y: number) =>
  [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)] as unknown as Rgb;
const isInk = (canvas: GameCanvas, x: number, y: number) => at(canvas, x, y)[0] === 0;
/** The inked pixels, one string per row: "#" for ink. */
const picture = (canvas: GameCanvas) =>
  Array.from({ length: canvas.height }, (_, y) =>
    Array.from({ length: canvas.width }, (_, x) => (isInk(canvas, x, y) ? "#" : ".")).join(""),
  );
const box = (canvas: GameCanvas, from: Point, to: Point) =>
  drawStroke(
    canvas,
    [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }, from],
    4,
    COLOURS.Black,
  );

describe("the palette", () => {
  it("has the game's 26 colours, all different", () => {
    expect(COLOUR_NAMES).toHaveLength(26);
    expect(new Set(Object.values(COLOURS).map(String)).size).toBe(26);
  });

  it("knows its names, and nothing else", () => {
    expect(isColourName("Skyblue")).toBe(true);
    for (const other of ["skyblue", "Teal", "toString", "", 3, null]) {
      expect(isColourName(other), String(other)).toBe(false);
    }
  });
});

describe("drawStroke", () => {
  it.each<[BrushSize, number]>([
    [4, 3],
    [10, 9],
    [20, 19],
    [32, 31],
    [40, 39],
  ])("a press of size %i is a round spot %i pixels wide", (size, wide) => {
    const canvas = blankCanvas(61, 61);
    drawStroke(canvas, [{ x: 30, y: 30 }], size, COLOURS.Black);
    const rows = picture(canvas).map((row) => row.replaceAll(".", "").length);
    expect(Math.max(...rows)).toBe(wide);
    expect(rows.filter((count) => count > 0)).toHaveLength(wide);
    const r = Math.floor(size / 2);
    for (let y = 0; y < 61; y++) {
      for (let x = 0; x < 61; x++) {
        expect(isInk(canvas, x, y)).toBe((x - 30) ** 2 + (y - 30) ** 2 < r * r);
      }
    }
  });

  it("stamps every pixel of the line, both ends included, in either direction", () => {
    const [there, back] = [blankCanvas(12, 7), blankCanvas(12, 7)];
    const [from, to] = [
      { x: 1, y: 1 },
      { x: 10, y: 4 },
    ];
    drawStroke(there, [from, to], 4, COLOURS.Black);
    drawStroke(back, [to, from], 4, COLOURS.Black);
    expect(picture(there)).toEqual([
      // Its middle: 1 and 2 on the second row, 3 to 5 on the next, 6 to 8, then 9 and 10.
      "####........",
      "#######.....",
      "##########..",
      "..##########",
      ".....#######",
      "........####",
      "............",
    ]);
    expect(isInk(back, 1, 1) && isInk(back, 10, 4)).toBe(true);
  });

  it("leaves out what lies beyond the canvas, and draws nothing without points", () => {
    const canvas = blankCanvas(10, 10);
    drawStroke(canvas, [], 10, COLOURS.Black);
    expect(picture(canvas).join("")).not.toContain("#");
    drawStroke(
      canvas,
      [
        { x: -3, y: 5 },
        { x: 14, y: 5 },
      ],
      4,
      COLOURS.Black,
    );
    expect(picture(canvas).filter((row) => row === "##########")).toHaveLength(3);
    expect(picture(canvas).filter((row) => row === "..........")).toHaveLength(7);
  });
});

describe("fillArea", () => {
  it("fills what a closed line surrounds, and says where that is", () => {
    const canvas = blankCanvas(40, 30);
    box(canvas, { x: 5, y: 5 }, { x: 30, y: 20 });
    const area = fillArea(canvas, { x: 15, y: 10 }, COLOURS.Red)!;
    expect(area).toMatchObject({
      area: 22 * 12,
      touchesEdge: false,
      minX: 7,
      maxX: 28,
      minY: 7,
      maxY: 18,
    });
    expect(at(canvas, 15, 10), "only looked at").toEqual(COLOURS.White);
    paintArea(canvas, area, COLOURS.Red);
    expect(at(canvas, 7, 7)).toEqual(COLOURS.Red);
    expect(at(canvas, 28, 18)).toEqual(COLOURS.Red);
    expect(at(canvas, 6, 10)).toEqual(COLOURS.Black);
    expect(at(canvas, 35, 25)).toEqual(COLOURS.White);
  });

  it("runs out through a gap of one pixel, but not through a corner", () => {
    const canvas = blankCanvas(20, 20);
    const ink = (x: number, y: number) =>
      canvas.data.fill(0, (y * 20 + x) * 4, (y * 20 + x) * 4 + 3);
    // A diamond of single pixels touching only at their corners.
    for (let i = 0; i <= 5; i++) {
      for (const [x, y] of [
        [10 - i, 5 + i],
        [10 + i, 5 + i],
        [10 - i, 15 - i],
        [10 + i, 15 - i],
      ] as const) {
        ink(x, y);
      }
    }
    expect(fillArea(canvas, { x: 10, y: 10 }, COLOURS.Red)).toMatchObject({
      area: 41,
      touchesEdge: false,
    });
    canvas.data.fill(255, (10 * 20 + 5) * 4, (10 * 20 + 5) * 4 + 3);
    expect(fillArea(canvas, { x: 10, y: 10 }, COLOURS.Red)).toMatchObject({ touchesEdge: true });
  });

  it.each([
    [2, true],
    [3, false],
  ])("a pixel %i away from the start's colour joins: %s", (difference, joins) => {
    for (const channel of [0, 1, 2]) {
      const canvas = blankCanvas(3, 1);
      canvas.data[4 + channel] = 255 - difference;
      const area = fillArea(canvas, { x: 0, y: 0 }, COLOURS.Red)!;
      expect(area.area).toBe(joins ? 3 : 1);
    }
  });

  it("compares with the start's colour, not with the neighbour's", () => {
    const canvas = blankCanvas(4, 1);
    [255, 253, 251, 249].forEach((red, x) => (canvas.data[x * 4] = red));
    expect(fillArea(canvas, { x: 0, y: 0 }, COLOURS.Red)!.area).toBe(2);
  });

  it("doesn't go on from one side of the canvas to the other", () => {
    const canvas = blankCanvas(3, 3);
    // Only the first row's end, the second row's start and end, and the third row's start are white.
    for (const i of [0, 1, 4, 7, 8]) canvas.data.fill(0, i * 4, i * 4 + 3);
    expect(fillArea(canvas, { x: 0, y: 1 }, COLOURS.Red)!.area).toBe(2);
    expect(fillArea(canvas, { x: 2, y: 1 }, COLOURS.Red)!.area).toBe(2);
  });

  it("does nothing where the colour is there already, or outside the canvas", () => {
    const canvas = blankCanvas(10, 10);
    expect(fillArea(canvas, { x: 3, y: 3 }, COLOURS.White)).toBeNull();
    for (const [x, y] of [
      [-1, 3],
      [3, -1],
      [10, 3],
      [3, 10],
    ] as const) {
      expect(fillArea(canvas, { x, y }, COLOURS.Red)).toBeNull();
    }
  });

  it.each([
    ["left", { x: 0, y: 5 }],
    ["right", { x: 9, y: 5 }],
    ["top", { x: 5, y: 0 }],
    ["bottom", { x: 5, y: 9 }],
  ])("sees that an area reaches the %s edge", (_, spot) => {
    const canvas = blankCanvas(10, 10);
    canvas.data.fill(0);
    canvas.data.fill(255, (spot.y * 10 + spot.x) * 4, (spot.y * 10 + spot.x) * 4 + 4);
    expect(fillArea(canvas, spot, COLOURS.Red)).toMatchObject({ area: 1, touchesEdge: true });
  });
});

it("copyCanvas gives a canvas of its own", () => {
  const canvas = blankCanvas(5, 5);
  const copy = copyCanvas(canvas);
  drawStroke(canvas, [{ x: 2, y: 2 }], 4, COLOURS.Black);
  expect(isInk(copy, 2, 2)).toBe(false);
  expect(copy).toMatchObject({ width: 5, height: 5 });
});
