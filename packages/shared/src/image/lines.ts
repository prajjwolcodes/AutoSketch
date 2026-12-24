// From thin lines of pixels to lines of points (docs/specs/09-image-fallback.md §4, steps 8–10).
import type { Point } from "../drawing";
import { around } from "./edges";

/** How far back, in points, a line's direction is taken from. */
const LOOK_BACK = 5;
/** A line with fewer points, all its joined pieces together, isn't closed into a loop. */
const SHORTEST_LOOP = 9;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** Its two ends touch. */
const isLoop = (line: readonly Point[]) => distance(line[0]!, line.at(-1)!) < 1.5;

export function lineLength(line: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < line.length; i++) length += distance(line[i]!, line[i - 1]!);
  return length;
}

/** Follows one-pixel-wide lines from pixel to pixel, straight on where lines cross. Loops close. */
export function followLines(mask: Uint8Array, width: number, height: number): Point[][] {
  const used = new Uint8Array(mask.length);
  const onLine = (i: number) => around(i, width, height).filter((j) => mask[j] === 1);
  const point = (i: number): Point => ({ x: i % width, y: Math.floor(i / width) });

  /** From `start` to where the line ends, each time to the free pixel that lies most straight on. */
  function walk(start: number): number[] {
    const path = [start];
    used[start] = 1;
    for (;;) {
      const here = path.at(-1)!;
      const from = point(here);
      const back = point(path[Math.max(0, path.length - 1 - LOOK_BACK)]!);
      let next = -1;
      let straightest = -Infinity;
      for (const j of onLine(here)) {
        if (used[j] === 1) continue;
        const [dx, dy] = [point(j).x - from.x, point(j).y - from.y];
        const straight =
          path.length < 2
            ? -Math.abs(dx) - Math.abs(dy) // no direction yet: rather not over a corner
            : (dx * (from.x - back.x) + dy * (from.y - back.y)) / Math.hypot(dx, dy);
        if (straight > straightest) [next, straightest] = [j, straight];
      }
      if (next === -1) return path;
      used[next] = 1;
      path.push(next);
    }
  }

  // From the lines' ends first, then from what is left: loops, and lines between two crossings.
  const ends: number[] = [];
  const others: number[] = [];
  mask.forEach((on, i) => {
    if (on === 1) (onLine(i).length === 1 ? ends : others).push(i);
  });
  const lines: Point[][] = [];
  for (const start of [...ends, ...others]) {
    if (used[start] === 1) continue;
    const onward = walk(start);
    const other = onLine(start).find((j) => used[j] === 0);
    const path = [...(other === undefined ? [] : walk(other).reverse()), ...onward];
    const [first, last] = [path[0]!, path.at(-1)!];
    if (path.length > 3) {
      // A branch begins on the line that it leaves.
      const near = new Set([...path.slice(0, 3), ...path.slice(-3)]);
      const touched = (end: number) => onLine(end).find((j) => used[j] === 1 && !near.has(j));
      const [atLast, atFirst] = [touched(last), touched(first)];
      if (atLast !== undefined) path.push(atLast);
      if (atFirst !== undefined) path.unshift(atFirst);
    }
    if (path.length >= SHORTEST_LOOP && onLine(last).includes(first)) path.push(first);
    lines.push(path.map(point));
  }
  return lines;
}

/** Joins lines whose ends are at most `gap` px apart, the nearest ends first. A loop closes too. */
export function joinEnds(lines: readonly Point[][], gap: number): Point[][] {
  // End 2i is where line i starts, end 2i + 1 where it stops; `end ^ 1` is the line's other end.
  const ends = lines.flatMap((line) => [line[0]!, line.at(-1)!]);
  const partner = new Map<number, number>();
  /** Lines joined so far have the same root. */
  const roots = lines.map((_, i) => i);
  const rootOf = (i: number): number =>
    roots[i] === i ? i : (roots[i] = rootOf(roots[i] as number));
  /** By root: how many points the lines joined so far have together. */
  const points = lines.map((line) => line.length);
  for (const [a, b] of closePairs(ends, gap)) {
    if (partner.has(a) || partner.has(b)) continue;
    const [rootA, rootB] = [rootOf(a >> 1), rootOf(b >> 1)];
    if (rootA !== rootB) {
      roots[rootA] = rootB;
      points[rootB]! += points[rootA]!;
    } else if (points[rootA]! < SHORTEST_LOOP) continue;
    partner.set(a, b).set(b, a);
  }

  const joined: Point[][] = [];
  const done = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    if (done.has(i)) continue;
    // Back to where the chain of lines starts; around a loop, until line i comes again.
    let start = 2 * i;
    for (;;) {
      const before = partner.get(start);
      if (before === undefined || before >> 1 === i) break;
      start = before ^ 1;
    }
    const path: Point[] = [];
    let end: number | undefined = start;
    while (end !== undefined && !done.has(end >> 1)) {
      const line: readonly Point[] = lines[end >> 1]!;
      done.add(end >> 1);
      path.push(...(end % 2 === 0 ? line : [...line].reverse()));
      end = partner.get(end ^ 1);
    }
    if (end === start) path.push(path[0]!);
    joined.push(path);
  }
  return joined;
}

/**
 * The pairs of points at most `gap` apart, nearest first, as indexes. They are looked up in a grid:
 * comparing every point with every other took a second on an engraving.
 */
function closePairs(points: readonly Point[], gap: number): [number, number][] {
  const cell = (value: number) => Math.floor(value / gap);
  const grid = new Map<string, number[]>();
  points.forEach(({ x, y }, i) => {
    const key = `${cell(x)},${cell(y)}`;
    const inCell = grid.get(key);
    if (inCell === undefined) grid.set(key, [i]);
    else inCell.push(i);
  });
  const pairs: { a: number; b: number; apart: number }[] = [];
  points.forEach((point, a) => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const b of grid.get(`${cell(point.x) + dx},${cell(point.y) + dy}`) ?? []) {
          if (b <= a) continue;
          const apart = distance(point, points[b]!);
          if (apart <= gap) pairs.push({ a, b, apart });
        }
      }
    }
  });
  pairs.sort((p, q) => p.apart - q.apart || p.a - q.a || p.b - q.b);
  return pairs.map(({ a, b }) => [a, b]);
}

/** Where a line ends less than `gap` px short of another one, it runs on to it. Whole px only. */
export function reachLines(
  lines: readonly Point[][],
  width: number,
  height: number,
  gap: number,
): Point[][] {
  /** The line that runs through each pixel, or -1. */
  const owner = new Int32Array(width * height).fill(-1);
  lines.forEach((line, i) => {
    for (const { x, y } of line) owner[y * width + x] = i;
  });
  const reach = Math.ceil(gap);
  return lines.map((line, i) => {
    if (line.length < 4 || isLoop(line)) return line;
    const onFrom = (end: Point, before: Point): Point[] => {
      let nearest: Point | null = null;
      let apart = gap;
      for (let y = Math.max(0, end.y - reach); y <= Math.min(height - 1, end.y + reach); y++) {
        for (let x = Math.max(0, end.x - reach); x <= Math.min(width - 1, end.x + reach); x++) {
          const other = owner[y * width + x]!;
          if (other === -1 || other === i) continue;
          const [dx, dy] = [x - end.x, y - end.y];
          const far = Math.hypot(dx, dy);
          // Onward only, not back along the line.
          if (far > 1 && dx * (end.x - before.x) + dy * (end.y - before.y) < 0) continue;
          if (far < apart) [nearest, apart] = [{ x, y }, far];
        }
      }
      return nearest === null ? [] : [nearest];
    };
    return [
      ...onFrom(line[0]!, line[Math.min(line.length - 1, LOOK_BACK)]!),
      ...line,
      ...onFrom(line.at(-1)!, line[Math.max(0, line.length - 1 - LOOK_BACK)]!),
    ];
  });
}

/** Each point becomes the mean of the 5 around it, which takes the pixels' steps out. Ends stay. */
export function smooth(line: readonly Point[]): Point[] {
  const loop = line.length > 6 && isLoop(line);
  const around = line.length - 1; // a loop's last point is its first one again
  return line.map((point, i) => {
    if (!loop && (i < 2 || i > line.length - 3)) return point;
    let [sumX, sumY] = [0, 0];
    for (let k = i - 2; k <= i + 2; k++) {
      const { x, y } = line[loop ? (k + around) % around : k]!;
      sumX += x;
      sumY += y;
    }
    return { x: sumX / 5, y: sumY / 5 };
  });
}
