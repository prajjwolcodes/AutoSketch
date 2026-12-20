import { describe, expect, it } from "vitest";
import type { Point, Stroke } from "../drawing";
import { fitStrokes } from "./fit";

const W = 800;
const H = 600;

function drawing(...strokes: [number, number][][]): { strokes: Stroke[] } {
  return { strokes: strokes.map((points) => [points.map((p) => p[0]), points.map((p) => p[1])]) };
}

function bounds(strokes: Point[][]) {
  const points = strokes.flat();
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  return { minX, maxX, minY, maxY, centerX: (minX + maxX) / 2, centerY: (minY + maxY) / 2 };
}

describe("fitStrokes", () => {
  it("square: limited by the canvas height, centered, inside the 12% margin", () => {
    const square: [number, number][] = [
      [0, 0],
      [255, 0],
      [255, 255],
      [0, 255],
      [0, 0],
    ];
    const fitted = fitStrokes(drawing(square), W, H);
    // scale = min(800·0.76, 600·0.76) / 255 = 456 / 255; box 456 × 456 centered on (400, 300).
    expect(fitted).toEqual([
      [
        { x: 172, y: 72 },
        { x: 628, y: 72 },
        { x: 628, y: 528 },
        { x: 172, y: 528 },
        { x: 172, y: 72 },
      ],
    ]);
  });

  it("wide: limited by the canvas width", () => {
    const fitted = fitStrokes(
      drawing([
        [0, 100],
        [255, 110],
      ]),
      W,
      H,
    );
    const b = bounds(fitted);
    expect(b.maxX - b.minX).toBe(608); // 800 · 0.76
    expect([b.minX, b.maxX]).toEqual([96, 704]);
    expect(b.centerX).toBe(400);
    expect(Math.abs(b.centerY - 300)).toBeLessThanOrEqual(0.5);
  });

  it("tall: limited by the canvas height", () => {
    const fitted = fitStrokes(
      drawing([
        [120, 0],
        [130, 255],
      ]),
      W,
      H,
    );
    const b = bounds(fitted);
    expect([b.minY, b.maxY]).toEqual([72, 528]);
    expect(b.maxX - b.minX).toBe(18); // 10 · 456 / 255 = 17.9
    expect(Math.abs(b.centerX - 400)).toBeLessThanOrEqual(0.5);
  });

  it("a non-square canvas wider than tall, and a taller one", () => {
    const square = drawing([
      [0, 0],
      [255, 255],
    ]);
    expect(bounds(fitStrokes(square, 1000, 500))).toMatchObject({
      minX: 310,
      maxX: 690,
      minY: 60,
      maxY: 440,
    });
    expect(bounds(fitStrokes(square, 300, 900))).toMatchObject({
      minX: 36,
      maxX: 264,
      minY: 336,
      maxY: 564,
    });
  });

  it("a single-point stroke stays one point; a one-point drawing lands at the center", () => {
    expect(fitStrokes(drawing([[37, 200]]), W, H)).toEqual([[{ x: 400, y: 300 }]]);
    // A dot at the box's midpoint (127 of 0..254) inside a larger drawing.
    const fitted = fitStrokes(
      drawing(
        [
          [0, 0],
          [254, 254],
        ],
        [[127, 127]],
      ),
      W,
      H,
    );
    expect(fitted[1]).toEqual([{ x: 400, y: 300 }]);
  });

  it("a perfectly straight vertical or horizontal line is centered", () => {
    expect(
      fitStrokes(
        drawing([
          [50, 0],
          [50, 255],
        ]),
        W,
        H,
      ),
    ).toEqual([
      [
        { x: 400, y: 72 },
        { x: 400, y: 528 },
      ],
    ]);
    expect(
      fitStrokes(
        drawing([
          [0, 9],
          [255, 9],
        ]),
        W,
        H,
      ),
    ).toEqual([
      [
        { x: 96, y: 300 },
        { x: 704, y: 300 },
      ],
    ]);
  });

  it("empty drawing → []; strokes without points are dropped", () => {
    expect(fitStrokes({ strokes: [] }, W, H)).toEqual([]);
    expect(fitStrokes({ strokes: [[[], []]] }, W, H)).toEqual([]);
    const fitted = fitStrokes(
      {
        strokes: [
          [[], []],
          [
            [0, 255],
            [0, 255],
          ],
          [[], []],
        ],
      },
      W,
      H,
    );
    expect(fitted).toHaveLength(1);
  });

  it("drops consecutive duplicate points, also ones that become equal when scaled down", () => {
    const fitted = fitStrokes(
      drawing([
        [0, 0],
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
        [255, 255],
        [0, 0],
      ]),
      100,
      100,
    );
    // scale 76 / 255 ≈ 0.298, offset 12: x = 0, 1 → 12 and x = 2, 3 → 13. The repeated (0, 0) and
    // each rounded pair collapse; the return to (0, 0) at the end is not consecutive, so it stays.
    expect(fitted).toEqual([
      [
        { x: 12, y: 12 },
        { x: 13, y: 12 },
        { x: 88, y: 88 },
        { x: 12, y: 12 },
      ],
    ]);
  });

  it("respects the margin ratio and keeps every point inside the canvas", () => {
    const square = drawing([
      [0, 0],
      [255, 255],
    ]);
    expect(bounds(fitStrokes(square, W, H, 0))).toMatchObject({ minY: 0, maxY: 599 }); // 600 would be off the canvas
    expect(bounds(fitStrokes(square, W, H, 0.25))).toMatchObject({ minY: 150, maxY: 450 });
  });

  it("ignores values past the shorter of xs and ys, and doesn't change its input", () => {
    const input = {
      strokes: [
        [
          [0, 255, 99],
          [0, 255],
        ],
      ] as Stroke[],
    };
    const copy = JSON.parse(JSON.stringify(input)) as typeof input;
    expect(fitStrokes(input, W, H)[0]).toHaveLength(2);
    expect(input).toEqual(copy);
  });
});
