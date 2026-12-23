import { describe, expect, it } from "vitest";
import { toDrawing } from "./to-drawing";

describe("toDrawing", () => {
  it("scales the larger side to 0..255, top-left at 0, rounded", () => {
    const result = toDrawing([
      [
        { x: 2, y: 3 },
        { x: 26, y: 3 },
        { x: 26, y: 15 },
      ],
    ]);
    expect(result).toEqual({
      ok: true,
      strokes: [
        [
          [0, 255, 255],
          [0, 0, 128],
        ],
      ],
      points: 3,
      epsilon: 2,
    });
  });

  it("keeps a polyline that rounds to one point as a dot, drops repeated points", () => {
    const result = toDrawing([
      [
        { x: 0, y: 0 },
        { x: 24, y: 24 },
      ],
      [
        { x: 12, y: 8 },
        { x: 12.01, y: 8 },
      ],
    ]);
    expect(result.ok && result.strokes[1]).toEqual([[128], [85]]);
  });

  it("simplifies with RDP at epsilon 2 in the 256 box", () => {
    // A straight line with a 1-unit wobble (in the 256 box) loses the wobble.
    const line = Array.from({ length: 11 }, (_, i) => ({ x: i * 25.5, y: i === 5 ? 1 : 0 }));
    const result = toDrawing([line, [{ x: 0, y: 100 }]]);
    expect(result.ok && result.strokes[0]).toEqual([
      [0, 255],
      [0, 0],
    ]);
  });

  it("rejects more than 50 strokes, and empty or single-point drawings", () => {
    const strokes = Array.from({ length: 51 }, (_, i) => [
      { x: i, y: 0 },
      { x: i, y: 10 },
    ]);
    expect(toDrawing(strokes)).toMatchObject({
      ok: false,
      reason: "too-many-strokes",
      strokes: 51,
    });
    expect(toDrawing(strokes.slice(0, 50)).ok).toBe(true);
    expect(toDrawing([])).toMatchObject({ ok: false, reason: "empty" });
    expect(toDrawing([[{ x: 3, y: 3 }]])).toMatchObject({ ok: false, reason: "empty" });
  });

  it("tries a larger epsilon before giving up on the point limit", () => {
    // A bump exactly 3 units high (the box is 255 tall, so the scale is 1): kept at ε 2 (3 > 2),
    // dropped at ε 3. With the dot: 4 points at ε 2, 3 at ε 3.
    const bump = [
      [
        { x: 0, y: 0 },
        { x: 50, y: 3 },
        { x: 100, y: 0 },
      ],
      [{ x: 0, y: 255 }],
    ];
    expect(toDrawing(bump, { maxPoints: 4 })).toMatchObject({ ok: true, epsilon: 2, points: 4 });
    expect(toDrawing(bump, { maxPoints: 3 })).toMatchObject({ ok: true, epsilon: 3, points: 3 });
    expect(toDrawing(bump, { maxPoints: 2 })).toMatchObject({
      ok: false,
      reason: "too-many-points",
      points: 3,
    });
    // The real limit: 25 full-height zigzags of 17 sharp corners each (425 points) that no
    // epsilon tried can thin.
    const zigzag = Array.from({ length: 17 }, (_, i) => ({ x: i * 15, y: i % 2 === 0 ? 0 : 255 }));
    const zigzags = Array.from({ length: 25 }, () => zigzag);
    expect(toDrawing(zigzags)).toMatchObject({ ok: false, reason: "too-many-points", points: 425 });
  });

  it("refuses non-finite coordinates, and handles shapes too big to spread into Math.min (T8.8)", () => {
    expect(() =>
      toDrawing([
        [
          { x: 0, y: 0 },
          { x: Number.NaN, y: 1 },
        ],
      ]),
    ).toThrow(SyntaxError);
    expect(() =>
      toDrawing([
        [
          { x: 0, y: 0 },
          { x: Infinity, y: 1 },
        ],
      ]),
    ).toThrow(SyntaxError);
    const long = Array.from({ length: 300_000 }, (_, i) => ({ x: i % 2, y: i / 1000 }));
    expect(toDrawing([long])).toMatchObject({ ok: true, points: 2 }); // a straight line, wobbling 1 unit
  });
});
