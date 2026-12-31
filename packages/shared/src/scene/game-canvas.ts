// The game's canvas in memory (docs/specs/02-skribbl-integration.md §5a): the same pixels that the
// game's brush and fill leave on its own, so a scene can be tried out before it is drawn.
//
// Indexes stay inside their arrays by construction; hence the `!`s.
import type { Point } from "../drawing";
import type { Raster } from "../image/paper";
import type { BrushSize } from "../messages";
import type { Rgb } from "./palette";

/** A canvas we can draw on: `Raster` (what `getImageData` gives) with pixels that can be written. */
export type GameCanvas = {
  readonly width: number;
  readonly height: number;
  data: Uint8ClampedArray;
};

/** The fill joins a pixel whose red, green and blue are each at most this far from the start's. */
export const FILL_TOLERANCE = 2;

export function blankCanvas(width: number, height: number): GameCanvas {
  return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
}

export function copyCanvas({ width, height, data }: GameCanvas): GameCanvas {
  return { width, height, data: data.slice() };
}

/** The rows of a brush's round stamp: at `dy`, the pixels from `-half` to `half`. */
function stampOf(size: BrushSize): { dy: number; half: number }[] {
  const radius = Math.floor(size / 2);
  const rows: { dy: number; half: number }[] = [];
  for (let dy = 1 - radius; dy < radius; dy++) {
    let half = 0;
    while ((half + 1) ** 2 + dy ** 2 < radius ** 2) half += 1;
    rows.push({ dy, half });
  }
  return rows;
}

const STAMPS = new Map<BrushSize, { dy: number; half: number }[]>();

/**
 * One brush stroke: a stamp where the pointer goes down, then a line of stamps to each further
 * point. A stamp inks every pixel nearer to its middle than half the size, in full colour: the
 * game's edges aren't smoothed.
 */
export function drawStroke(
  canvas: GameCanvas,
  points: readonly Point[],
  size: BrushSize,
  colour: Rgb,
): void {
  const { width, height, data } = canvas;
  let stamp = STAMPS.get(size);
  if (stamp === undefined) STAMPS.set(size, (stamp = stampOf(size)));
  const rows = stamp;
  const press = (x: number, y: number) => {
    for (const { dy, half } of rows) {
      const row = y + dy;
      if (row < 0 || row >= height) continue;
      const end = Math.min(width - 1, x + half);
      for (let i = Math.max(0, x - half); i <= end; i++) {
        const at = (row * width + i) * 4;
        data[at] = colour[0];
        data[at + 1] = colour[1];
        data[at + 2] = colour[2];
      }
    }
  };
  const first = points[0];
  if (first !== undefined) press(first.x, first.y);
  for (let i = 1; i < points.length; i++) alongLine(points[i - 1]!, points[i]!, press);
}

/** Calls `visit` for each pixel of the straight line between two pixels, ends included (Bresenham). */
export function alongLine(from: Point, to: Point, visit: (x: number, y: number) => void): void {
  const across = Math.abs(to.x - from.x);
  const down = Math.abs(to.y - from.y);
  const stepX = from.x < to.x ? 1 : -1;
  const stepY = from.y < to.y ? 1 : -1;
  let { x, y } = from;
  let error = across - down;
  visit(x, y);
  while (x !== to.x || y !== to.y) {
    const twice = 2 * error;
    if (twice > -down) {
      error -= down;
      x += stepX;
    }
    if (twice < across) {
      error += across;
      y += stepY;
    }
    visit(x, y);
  }
}

/** What a press with the fill tool colours. */
export type FillArea = {
  /** How many pixels. */
  area: number;
  /** One of them lies on the canvas's edge. */
  touchesEdge: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** The pixels, as row × width + column. */
  pixels: Int32Array;
};

/**
 * The pixels a press with the fill tool at `start` would colour, without colouring them. Works on
 * our canvas and on the game's own pixels alike. The fill spreads up, down, left and right to the
 * pixels of nearly the start's colour (`FILL_TOLERANCE`), but for those that have the new colour
 * already. Null if the press does nothing: outside the canvas, or the start has the new colour.
 */
export function fillArea(
  { width, height, data }: Raster,
  start: Point,
  colour: Rgb,
): FillArea | null {
  if (start.x < 0 || start.y < 0 || start.x >= width || start.y >= height) return null;
  const first = start.y * width + start.x;
  const red = data[first * 4]!;
  const green = data[first * 4 + 1]!;
  const blue = data[first * 4 + 2]!;
  const [newRed, newGreen, newBlue] = colour;
  const joins = (i: number) => {
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    return (
      Math.abs(r - red) <= FILL_TOLERANCE &&
      Math.abs(g - green) <= FILL_TOLERANCE &&
      Math.abs(b - blue) <= FILL_TOLERANCE &&
      !(r === newRed && g === newGreen && b === newBlue)
    );
  };
  if (!joins(first)) return null;

  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let end = 0;
  const add = (i: number) => {
    if (seen[i] === 1 || !joins(i)) return;
    seen[i] = 1;
    queue[end++] = i;
  };
  let [minX, minY, maxX, maxY] = [start.x, start.y, start.x, start.y];
  add(first);
  for (let next = 0; next < end; next++) {
    const i = queue[next]!;
    const x = i % width;
    const y = (i - x) / width;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (x > 0) add(i - 1);
    if (x < width - 1) add(i + 1);
    if (y > 0) add(i - width);
    if (y < height - 1) add(i + width);
  }
  const touchesEdge = minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1;
  return { area: end, touchesEdge, minX, minY, maxX, maxY, pixels: queue.slice(0, end) };
}

/** Colours what `fillArea` found: the fill itself. */
export function paintArea({ data }: GameCanvas, { pixels }: FillArea, colour: Rgb): void {
  for (const i of pixels) {
    data[i * 4] = colour[0];
    data[i * 4 + 1] = colour[1];
    data[i * 4 + 2] = colour[2];
  }
}
