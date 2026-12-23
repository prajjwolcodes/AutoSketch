import { describe, expect, it } from "vitest";
import type { BucketIcon } from "../data";
import type { Stroke } from "../drawing";
import {
  ALIKE_DISTANCE,
  differenceOrder,
  drawingDistance,
  orderByDifference,
  wordIcons,
} from "./difference";

const square = (left: number, top: number, side: number): Stroke => [
  [left, left + side, left + side, left, left],
  [top, top, top + side, top + side, top],
];
const line = (x1: number, y1: number, x2: number, y2: number): Stroke => [
  [x1, x2],
  [y1, y2],
];
const SQUARE = [square(0, 0, 255)];

describe("drawingDistance", () => {
  it("is 0 for the same picture, wherever it sits and however its lines are cut up", () => {
    expect(drawingDistance(SQUARE, SQUARE)).toBe(0);
    expect(drawingDistance([square(0, 0, 100)], [square(150, 40, 100)])).toBeCloseTo(0, 9);
    const inPieces = [line(0, 0, 0, 255), line(0, 255, 255, 255), line(255, 255, 255, 0)];
    expect(drawingDistance(SQUARE, [...inPieces, line(255, 0, 0, 0)])).toBeLessThan(1);
  });

  it("is about how far apart the lines are: a square and one 20 units smaller", () => {
    // Each side is 10 units inside the other's.
    const distance = drawingDistance(SQUARE, [square(0, 0, 235)]);
    expect(distance).toBeGreaterThan(9);
    expect(distance).toBeLessThan(12);
  });

  it("counts a part only one of them has, in either direction", () => {
    const withCross = [...SQUARE, line(0, 0, 255, 255), line(255, 0, 0, 255)];
    expect(drawingDistance(SQUARE, withCross)).toBeGreaterThan(20);
    expect(drawingDistance(withCross, SQUARE)).toBe(drawingDistance(SQUARE, withCross));
  });

  it("samples along long lines, not only their ends", () => {
    // The ends are the same four corners; only the lines between them differ.
    const sides = [line(0, 0, 255, 0), line(0, 255, 255, 255)];
    const cross = [line(0, 0, 255, 255), line(0, 255, 255, 0)];
    expect(drawingDistance(sides, cross)).toBeGreaterThan(30);
  });

  it("handles dots and drawings without points", () => {
    const dot: Stroke[] = [[[128], [128]]];
    expect(drawingDistance(dot, [[[3], [7]]])).toBe(0); // both centered
    expect(drawingDistance([], [])).toBe(0);
    expect(drawingDistance([], dot)).toBe(Infinity);
    expect(drawingDistance([[[], []]], dot)).toBe(Infinity);
  });
});

describe("differenceOrder", () => {
  /** Distances between points on a line: |a − b|. */
  const onLine =
    (...at: number[]) =>
    (i: number, j: number) =>
      Math.abs(at[i]! - at[j]!);

  it("keeps the first, then takes the one least like all those before it", () => {
    // From 0: 100 is farthest; then 50 is 50 from both, 20 only 20 from the first.
    expect(differenceOrder(4, onLine(0, 20, 100, 50))).toEqual([0, 2, 3, 1]);
  });

  it("leaves out what looks like one already shown, at any point", () => {
    expect(differenceOrder(4, onLine(0, 5, 100, 95))).toEqual([0, 2]);
    expect(differenceOrder(2, onLine(0, ALIKE_DISTANCE - 0.01))).toEqual([0]);
    expect(differenceOrder(2, onLine(0, ALIKE_DISTANCE))).toEqual([0, 1]);
  });

  it("breaks ties by the given order", () => {
    expect(differenceOrder(3, onLine(0, 40, -40))).toEqual([0, 1, 2]);
    expect(differenceOrder(3, onLine(0, -40, 40))).toEqual([0, 1, 2]);
  });

  it("handles no items and one", () => {
    expect(differenceOrder(0, () => 0)).toEqual([]);
    expect(differenceOrder(1, () => 0)).toEqual([0]);
  });
});

describe("wordIcons", () => {
  const icon = (id: string, strokes: Stroke[]) => {
    const [set, name] = id.split(":") as [string, string];
    return { set, icon: name, strokes };
  };
  const ids = (lists: BucketIcon[][]) => wordIcons(lists).map((i) => `${i.set}:${i.icon}`);
  const CROSS = [line(0, 0, 255, 255), line(255, 0, 0, 255)];
  const square1 = icon("one:heart", SQUARE);
  const cross = icon("two:hearts", CROSS);

  it("keeps the first key's first icon first, whatever the others look like", () => {
    expect(ids([[square1], [cross]])).toEqual(["one:heart", "two:hearts"]);
    expect(ids([[cross], [square1]])).toEqual(["two:hearts", "one:heart"]);
  });

  it("takes an icon two keys share once (an Iconify alias), and leaves out near-copies", () => {
    const nearly = icon("three:heart", [square(0, 0, 250)]);
    expect(
      ids([
        [square1, nearly],
        [square1, cross],
      ]),
    ).toEqual(["one:heart", "two:hearts"]);
    // The same icon name in another set is another icon.
    expect(ids([[square1, icon("two:heart", CROSS)]])).toEqual(["one:heart", "two:heart"]);
  });

  it("handles one icon, and none", () => {
    expect(ids([[square1]])).toEqual(["one:heart"]);
    expect(ids([])).toEqual([]);
  });
});

describe("orderByDifference", () => {
  it("orders the items by their drawings", () => {
    const items = [
      { id: "square", strokes: SQUARE },
      { id: "nearly", strokes: [square(0, 0, 250)] },
      { id: "corner", strokes: [line(0, 0, 0, 255), line(0, 255, 255, 255)] },
      { id: "cross", strokes: [line(0, 0, 255, 255), line(255, 0, 0, 255)] },
    ];
    const order = orderByDifference(items, (item) => item.strokes);
    expect(order[0]!.id).toBe("square");
    expect(new Set(order.map((item) => item.id))).toEqual(new Set(["square", "corner", "cross"]));
    expect(drawingDistance(SQUARE, order[1]!.strokes)).toBeGreaterThanOrEqual(
      drawingDistance(SQUARE, order[2]!.strokes),
    );
  });
});
