// Small solid spots, such as eyes and buttons (docs/specs/09-image-fallback.md §4, step 7).
import type { Point } from "../drawing";
import { around } from "./edges";
import type { DetailLevel } from "./levels";

/** The size of a spot: at least this many pixels, and at most a square of this share of the longer side. */
const SMALLEST_SPOT = 6;
const LARGEST_SPOT = 0.09;
/** On average it is this many times as dark as where a line may start: a solid spot, not a shade. */
const SOLID = 2;
/** With a line this near, in px, it is drawn already. */
const LINE_NEAR = 2;
/** The brush makes everything this much larger all around, in px, so the outline lies that far inside. */
const BRUSH = 1.5;

/** The level's darkest and largest spots that none of `lines` runs through, each as a dot or an ellipse. */
export function findDots(
  mask: Uint8Array,
  strength: Float32Array,
  width: number,
  height: number,
  lines: readonly (readonly Point[])[],
  level: DetailLevel,
): Point[][] {
  const drawn = new Uint8Array(mask.length);
  for (const { x, y } of lines.flat()) {
    for (let row = Math.round(y) - LINE_NEAR; row <= Math.round(y) + LINE_NEAR; row++) {
      for (let column = Math.round(x) - LINE_NEAR; column <= Math.round(x) + LINE_NEAR; column++) {
        if (column >= 0 && column < width) drawn[row * width + column] = 1; // no row: no effect
      }
    }
  }
  const largest = (Math.max(width, height) * LARGEST_SPOT) ** 2;
  const spots: { weight: number; pixels: number[] }[] = [];
  const seen = new Uint8Array(mask.length);
  mask.forEach((on, start) => {
    if (on === 0 || seen[start] === 1) return;
    // The list grows while it is walked through, so this collects everything connected to `start`.
    const pixels = [start];
    seen[start] = 1;
    let weight = 0;
    for (const i of pixels) {
      weight += strength[i]!;
      for (const j of around(i, width, height)) {
        if (mask[j] === 0 || seen[j] === 1) continue;
        seen[j] = 1;
        pixels.push(j);
      }
    }
    if (pixels.length < SMALLEST_SPOT || pixels.length > largest) return;
    if (weight / pixels.length < level.start * SOLID || pixels.some((i) => drawn[i] === 1)) return;
    spots.push({ weight, pixels });
  });
  return spots
    .sort((a, b) => b.weight - a.weight)
    .slice(0, level.maxDots)
    .map(({ pixels }) => outline(pixels, width));
}

/** A dot for a tiny spot, else an ellipse as wide and high as the spot, less the brush. */
function outline(pixels: readonly number[], width: number): Point[] {
  const xs = pixels.map((i) => i % width);
  const ys = pixels.map((i) => Math.floor(i / width));
  const [left, right, top, bottom] = [min(xs), max(xs), min(ys), max(ys)];
  const [x, y] = [(left + right) / 2, (top + bottom) / 2];
  const halfWidth = Math.max(0.3, (right - left) / 2 - BRUSH);
  const halfHeight = Math.max(0.3, (bottom - top) / 2 - BRUSH);
  if (halfWidth < 1 && halfHeight < 1) {
    return [
      { x: x - 0.3, y },
      { x: x + 0.3, y },
    ];
  }
  return Array.from({ length: 9 }, (_, i) => ({
    x: x + halfWidth * Math.cos((i * Math.PI) / 4),
    y: y + halfHeight * Math.sin((i * Math.PI) / 4),
  }));
}

const min = (values: readonly number[]) => values.reduce((a, b) => Math.min(a, b));
const max = (values: readonly number[]) => values.reduce((a, b) => Math.max(a, b));
