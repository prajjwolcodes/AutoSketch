// The steps from thin lines of pixels to lines of points, each on its own (spec 09 §4, steps 8–10).
// What they do together is in test/tracer.test.ts.
import { describe, expect, it } from "vitest";
import type { Point } from "../drawing";
import { followLines, joinEnds, lineLength, reachLines, smooth } from "./lines";

const p = (x: number, y: number): Point => ({ x, y });
/** Every whole px from (x, y) on, `count` of them, in steps of (dx, dy). */
const run = (x: number, y: number, dx: number, dy: number, count: number): Point[] =>
  Array.from({ length: count }, (_, i) => p(x + dx * i, y + dy * i));
const ends = (line: readonly Point[]) => [line[0], line.at(-1)];

/** A mask from rows of text, `#` for a pixel that is on. */
function mask(...rows: string[]): [Uint8Array, number, number] {
  const width = rows[0]!.length;
  return [Uint8Array.from(rows.join(""), (c) => (c === "#" ? 1 : 0)), width, rows.length];
}

describe("followLines", () => {
  it("follows a line from one end to the other, whichever pixel comes first", () => {
    const lines = followLines(...mask("..###..", ".#...#.", "#.....#"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveLength(7);
    expect(ends(lines[0]!)).toEqual([p(0, 2), p(6, 2)]);
  });

  it("goes straight on at a crossing; the line it cut there is whole again once ends are joined", () => {
    const pieces = followLines(
      ...mask(
        "....#....",
        "....#....",
        "....#....",
        "....#....",
        "#########",
        "....#....",
        "....#....",
      ),
    );
    expect(pieces).toHaveLength(3);
    expect(ends(pieces[0]!)).toEqual([p(4, 0), p(4, 6)]);
    const lines = joinEnds(pieces, 1);
    expect(lines).toHaveLength(2);
    const across = lines[1]!.map(({ x }) => x);
    expect([Math.min(...across), Math.max(...across)]).toEqual([0, 8]);
    expect(lines[1]!.every(({ y }) => y === 4)).toBe(true);
  });

  it("a branch begins on the line that it leaves", () => {
    const lines = followLines(
      ...mask("###########", ".....#.....", ".....#.....", ".....#.....", ".....#....."),
    );
    expect(lines).toHaveLength(2);
    const stem = lines.find((line) => line.some(({ y }) => y === 4))!;
    expect(stem.some(({ y }) => y === 0)).toBe(true);
  });

  it("starts at the ends: an arrow is its tip's two sides as one line, and the shaft", () => {
    const lines = followLines(
      ...mask("...#...", "..###..", ".#.#.#.", "#..#..#", "...#...", "...#...", "...#..."),
    );
    expect(lines).toHaveLength(2);
    expect(ends(lines[0]!)).toEqual([p(0, 3), p(6, 3)]);
  });

  it("a line without an end of its own is followed both ways: an arch between two posts", () => {
    const lines = followLines(
      ...mask(
        "#.......#",
        "#...#...#",
        "#..#.#..#",
        "#.#...#.#",
        "##.....##",
        "#.......#",
        "#.......#",
      ),
    );
    expect(lines).toHaveLength(3);
    const arch = lines.find((line) => line.some(({ x }) => x === 4))!;
    expect(new Set(arch.map(({ x }) => x)).size).toBe(9); // from post to post
  });

  it("a loop closes: its last point is its first one", () => {
    const lines = followLines(...mask("..####..", ".#....#.", "#......#", ".#....#.", "..####.."));
    expect(lines).toHaveLength(1);
    expect(lines[0]![0]).toEqual(lines[0]!.at(-1));
    expect(lines[0]).toHaveLength(15);
  });

  it("nothing on: no lines", () => {
    expect(followLines(...mask("....", "...."))).toEqual([]);
  });
});

describe("joinEnds", () => {
  const left = run(0, 0, 1, 0, 5); // to (4, 0)
  const right = run(8, 0, 1, 0, 5); // from (8, 0) to (12, 0)
  const back = (line: Point[]) => [...line].reverse();

  it.each([
    ["one after the other", left, right],
    ["the second one backwards", left, back(right)],
    ["the first one backwards", back(left), right],
    ["both backwards", back(left), back(right)],
  ])("makes one line of two whose ends are near: %s", (_, a, b) => {
    const joined = joinEnds([a, b], 4);
    expect(joined).toHaveLength(1);
    expect(lineLength(joined[0]!)).toBe(12); // 4 + 4 across the gap + 4: no detour
    expect(joined[0]).toHaveLength(10);
  });

  it("up to the gap, not beyond", () => {
    expect(joinEnds([left, right], 4)).toHaveLength(1);
    expect(joinEnds([left, right], 3.9)).toEqual([left, right]);
  });

  it("the nearest ends first, and each end once", () => {
    const nearer = run(4, 2, 0, 1, 5); // 2 px from left's end; right's is 4 px away
    const joined = joinEnds([left, right, nearer], 5);
    expect(joined).toHaveLength(2);
    expect(joined).toContainEqual(right);
  });

  it("a chain of three becomes one line, in order", () => {
    const joined = joinEnds([right, left, run(16, 0, 1, 0, 5)], 4);
    expect(joined).toHaveLength(1);
    const xs = joined[0]!.map(({ x }) => x);
    expect(xs[0] === 0 ? xs : xs.reverse()).toEqual([...xs].sort((a, b) => a - b));
    expect(xs).toHaveLength(15);
  });

  it("two halves of a ring become a loop that ends where it starts", () => {
    const upper = [p(0, 0), p(0, -4), p(4, -8), p(8, -4), p(8, 0)];
    const lower = [p(8, 2), p(8, 6), p(4, 10), p(0, 6), p(0, 2)];
    const joined = joinEnds([upper, lower], 2);
    expect(joined).toHaveLength(1);
    expect(joined[0]).toHaveLength(11);
    expect(joined[0]![0]).toEqual(joined[0]!.at(-1));
  });

  it("a line's own ends close into a loop from 9 points on", () => {
    const almost = [...run(0, 0, 1, 0, 3), p(3, 1), p(3, 2), p(2, 3), p(1, 3), p(0, 2)]; // 8
    expect(joinEnds([almost], 2)).toEqual([almost]);
    const longer = [...almost, p(0, 1)];
    expect(joinEnds([longer], 2)).toEqual([[...longer, p(0, 0)]]);
  });
});

describe("reachLines", () => {
  const bar = run(0, 0, 1, 0, 21);

  it("runs a line on to the one it stops just short of, at either end", () => {
    const stem = run(10, 3, 0, 1, 10);
    expect(reachLines([bar, stem], 30, 30, 4)).toEqual([bar, [p(10, 0), ...stem]]);
    const upside = [...stem].reverse();
    expect(reachLines([bar, upside], 30, 30, 4)).toEqual([bar, [...upside, p(10, 0)]]);
  });

  it("not over the whole gap or more", () => {
    const stem = run(10, 4, 0, 1, 10);
    expect(reachLines([bar, stem], 30, 30, 4)).toEqual([bar, stem]);
  });

  it("onward only: a line running past another one isn't bent back to it", () => {
    const away = run(10, 3, 0, 1, 10); // its other end is at (10, 12)
    const behind = run(12, 8, 1, 0, 5); // 2 px beside the stem, 4 px back from that end
    expect(reachLines([away, behind], 30, 30, 5)[0]).toEqual(away);
  });

  it("leaves loops and very short lines alone", () => {
    const loop = [p(10, 3), p(12, 4), p(12, 6), p(10, 7), p(8, 6), p(8, 4), p(10, 3)];
    const short = run(18, 2, 0, 1, 3);
    expect(reachLines([bar, loop, short], 30, 30, 5)).toEqual([bar, loop, short]);
  });
});

describe("smooth", () => {
  it("takes the steps out of a slanting line, and keeps its ends", () => {
    const steps = Array.from({ length: 20 }, (_, i) => p(i, Math.floor(i / 2)));
    const smoothed = smooth(steps);
    expect(ends(smoothed)).toEqual(ends(steps));
    for (const { x, y } of smoothed.slice(2, -2)) {
      expect(Math.abs(y - (x / 2 - 0.25))).toBeLessThan(0.11);
    }
  });

  it("goes around a loop, over the place where it closes", () => {
    const corner = run(0, 0, 1, 0, 10);
    const loop = [
      ...corner,
      ...run(10, 0, 0, 1, 10),
      ...run(10, 10, -1, 0, 10),
      ...run(0, 10, 0, -1, 11),
    ];
    const smoothed = smooth(loop);
    expect(smoothed[0]).toEqual(smoothed.at(-1));
    expect(smoothed[0]).toEqual(p(0.6, 0.6)); // the corner itself gets rounded
  });

  it("a line of a few points stays as it is", () => {
    const line = [p(0, 0), p(3, 1), p(5, 7), p(9, 2)];
    expect(smooth(line)).toEqual(line);
  });
});
