// Finding the lines' pixels, each step on its own (spec 09 §4, steps 5, 6 and 8).
import { describe, expect, it } from "vitest";
import { seededRandom } from "../strokes/random";
import { around, darkerThanAround, keepLines, thin } from "./edges";
import type { Planes } from "./paper";

const SIDE = 40;
/** A plane whose pixel (x, y) is `value(x, y)`. */
const plane = (value: (x: number, y: number) => number) =>
  Float32Array.from({ length: SIDE * SIDE }, (_, i) => value(i % SIDE, Math.floor(i / SIDE)));
const flat = plane(() => 200);
const middle = (strength: Float32Array) =>
  Array.from(strength.slice((SIDE / 2) * SIDE, (SIDE / 2 + 1) * SIDE));

describe("darkerThanAround", () => {
  const edge = plane((x) => (x < 20 ? 60 : 200)); // dark up to x = 19

  it("answers on the dark side of an edge, and below 0 on the light side", () => {
    const row = middle(darkerThanAround([edge, edge, edge], SIDE, SIDE));
    const strongest = row.indexOf(Math.max(...row));
    expect(strongest).toBeGreaterThanOrEqual(17);
    expect(strongest).toBeLessThanOrEqual(19);
    expect(Math.min(...row)).toBe(row[39 - strongest]);
    expect(row[0]).toBeCloseTo(0, 3); // beyond the border the image goes on as it is
    expect(row[39]).toBeCloseTo(0, 3);
  });

  it("answers along the middle of a dark line", () => {
    const line = plane((x) => (x >= 18 && x <= 22 ? 20 : 220));
    const row = middle(darkerThanAround([line, line, line], SIDE, SIDE));
    expect(row.indexOf(Math.max(...row))).toBe(20);
  });

  it("takes the color that differs most, whichever it is, with its sign", () => {
    const only = (channel: number): Planes =>
      [0, 1, 2].map((c) => (c === channel ? edge : flat)) as unknown as Planes;
    const all = darkerThanAround([edge, edge, edge], SIDE, SIDE);
    for (const channel of [0, 1, 2]) {
      expect(darkerThanAround(only(channel), SIDE, SIDE)).toEqual(all);
    }
  });

  it("works across the image as well as down it", () => {
    const across = plane((_, y) => (y < 20 ? 60 : 200));
    const down = darkerThanAround([edge, edge, edge], SIDE, SIDE);
    const strength = darkerThanAround([across, across, across], SIDE, SIDE);
    expect(strength[15 * SIDE + 30]).toBeCloseTo(down[30 * SIDE + 15]!, 3);
    expect(strength[18 * SIDE + 5]).toBeCloseTo(down[5 * SIDE + 18]!, 3);
  });
});

describe("keepLines", () => {
  it("goes on from a strong pixel through weaker ones, also over a corner, and no further", () => {
    // 5 starts, 2 goes on: the right part never reaches 5.
    const strength = Float32Array.from([
      ...[0, 6, 0, 0, 0, 0, 3],
      ...[0, 0, 2, 1.9, 3, 0, 4],
      ...[0, 0, 0, 0, 0, 0, 4.9],
    ]);
    expect(Array.from(keepLines(strength, 7, 3, 5, 2))).toEqual([
      ...[0, 1, 0, 0, 0, 0, 0],
      ...[0, 0, 1, 0, 0, 0, 0],
      ...[0, 0, 0, 0, 0, 0, 0],
    ]);
  });

  it("a pixel that just reaches the start counts", () => {
    expect(Array.from(keepLines(Float32Array.from([5, 4.99]), 2, 1, 5, 5))).toEqual([1, 0]);
  });
});

describe("thin", () => {
  it("makes a thick bar one pixel wide, along its middle, and leaves the mask alone", () => {
    const [width, height] = [30, 11];
    const mask = Uint8Array.from({ length: width * height }, (_, i) => {
      const [x, y] = [i % width, Math.floor(i / width)];
      return x >= 3 && x < 27 && y >= 3 && y < 8 ? 1 : 0;
    });
    const before = mask.slice();
    const thinned = thin(mask, width, height);
    expect(mask).toEqual(before);
    for (let x = 8; x < 22; x++) {
      const column = Array.from({ length: height }, (_, y) => thinned[y * width + x]!);
      expect(column.reduce((a, b) => a + b)).toBe(1);
      expect(Math.abs(column.indexOf(1) - 5)).toBeLessThanOrEqual(1);
    }
  });

  it("leaves a line that is thin already as it is, to its ends", () => {
    const mask = Uint8Array.from({ length: 100 }, (_, i) => (i % 11 === 0 ? 1 : 0)); // a diagonal
    expect(thin(mask, 10, 10)).toEqual(mask);
  });

  /** The mask after thinning; "#" is on. */
  const thinnedRows = (...rows: string[]) => {
    const width = rows[0]!.length;
    const mask = Uint8Array.from(rows.join(""), (pixel) => (pixel === "#" ? 1 : 0));
    const result = Array.from(thin(mask, width, rows.length), (on) => (on === 1 ? "#" : ".")).join(
      "",
    );
    return rows.map((_, y) => result.slice(y * width, (y + 1) * width));
  };

  it("a slanting line two pixels wide is kept, one pixel wide, whichever way it goes", () => {
    const down = ["##....", ".##...", "..##..", "...##.", "....##", ".....#"];
    const mirrored = (rows: string[]) => rows.map((row) => [...row].reverse().join(""));
    const thinned = [down, mirrored(down), down.toReversed(), mirrored(down.toReversed())].map(
      (rows) => thinnedRows(...rows),
    );
    expect(thinned).toEqual([
      ["##....", "..#...", "...#..", "....#.", ".....#", ".....#"],
      [".....#", "....#.", "...#..", "..#...", ".#....", "#....."],
      [".....#", ".....#", "....#.", "...#..", "..#...", "##...."],
      ["#.....", ".#....", "..#...", "...#..", "....#.", ".....#"],
    ]);
  });

  it("a dent in a ragged area isn't eaten into: what is left runs through the middle", () => {
    const ragged = [".......", ".#####.", "...##..", ".#####.", ".#####.", ".###...", "......."];
    const middle = [".......", ".##..#.", "...##..", "...#...", ".......", ".......", "......."];
    expect(thinnedRows(...ragged)).toEqual(middle);
  });

  it("no piece is lost or cut in two, and no hole opens or closes", () => {
    const side = 12;
    /** How many pieces the pixels that are `on` make; over their corners too, or not. */
    function pieces(mask: Uint8Array, on: number, corners: boolean): number {
      const seen = new Set<number>();
      let count = 0;
      mask.forEach((value, start) => {
        if (value !== on || seen.has(start)) return;
        count += 1;
        const open = [start];
        for (let i = open.pop(); i !== undefined; i = open.pop()) {
          if (seen.has(i)) continue;
          seen.add(i);
          for (const j of around(i, side, side)) {
            const overCorner = i % side !== j % side && Math.abs(i - j) > 1;
            if (mask[j] === on && (corners || !overCorner)) open.push(j);
          }
        }
      });
      return count;
    }
    const random = seededRandom(3);
    for (let n = 0; n < 200; n++) {
      const share = 0.3 + random() * 0.6;
      const mask = Uint8Array.from({ length: side * side }, (_, i) => {
        const edge = i < side || i >= side * (side - 1) || i % side === 0 || i % side === side - 1;
        return !edge && random() < share ? 1 : 0;
      });
      const thinned = thin(mask, side, side);
      expect(pieces(thinned, 1, true)).toBe(pieces(mask, 1, true));
      expect(pieces(thinned, 0, false)).toBe(pieces(mask, 0, false));
    }
  });

  it("where lines meet, all stay connected", () => {
    // A line that forks, a crossing, and a branch that leaves a straight line.
    const fork = ["..#..", "..#..", "..###", ".#...", "#...."];
    const crossing = ["..#..", "..#..", "#####", "..#..", "..#.."];
    for (const rows of [fork, crossing]) expect(thinnedRows(...rows)).toEqual(rows);
    const branch = ["..#..", "..#..", "..###", "..#..", "..#.."];
    expect(thinnedRows(...branch)).toEqual(["..#..", "..#..", "...##", "..#..", "..#.."]);
  });
});
