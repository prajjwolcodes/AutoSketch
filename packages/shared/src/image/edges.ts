// Where the lines are (docs/specs/09-image-fallback.md §4, steps 5, 6 and 8).
import type { Planes } from "./paper";

/** How soft the image is made first, and what each pixel is then compared with, in px. */
const SIGMA = 1.4;
const SIGMA_AROUND = SIGMA * 1.6;

/**
 * How much darker each pixel is than what is around it (a difference of Gaussians), below 0 where it
 * is lighter; of red, green and blue the one that differs most. An edge gives a ridge on its dark
 * side, a dark line one along its middle.
 */
export function darkerThanAround(planes: Planes, width: number, height: number): Float32Array {
  const strongest = new Float32Array(width * height);
  for (const plane of planes) {
    const here = blur(plane, width, height, SIGMA);
    const around = blur(plane, width, height, SIGMA_AROUND);
    for (let i = 0; i < strongest.length; i++) {
      const darker = Math.fround(around[i]! - here[i]!);
      if (Math.abs(darker) > Math.abs(strongest[i]!)) strongest[i] = darker;
    }
  }
  return strongest;
}

/** Gaussian blur; beyond the border the image goes on with its border's pixels. */
function blur(source: Float32Array, width: number, height: number, sigma: number): Float32Array {
  const reach = Math.ceil(sigma * 3);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)),
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  /** One direction: `rows` of `length` pixels, `step` from a pixel to the next, `next` from row to row. */
  const pass = (from: Float32Array, step: number, length: number, next: number, rows: number) => {
    const to = new Float32Array(from.length);
    const line = new Float32Array(length + 2 * reach);
    for (let row = 0; row < rows; row++) {
      for (let k = 0; k < length; k++) line[reach + k] = from[row * next + k * step]!;
      line.fill(line[reach]!, 0, reach);
      line.fill(line[reach + length - 1]!, reach + length);
      for (let k = 0; k < length; k++) {
        let sum = 0;
        for (let i = 0; i < weights.length; i++) sum += weights[i]! * line[k + i]!;
        to[row * next + k * step] = sum / total;
      }
    }
    return to;
  };
  return pass(pass(source, 1, width, width, height), width, height, 1, width);
}

/** 1 for each pixel that reaches `start`, and for those from `goOn` up that are connected to one. */
export function keepLines(
  strength: Float32Array,
  width: number,
  height: number,
  start: number,
  goOn: number,
): Uint8Array {
  const mask = new Uint8Array(strength.length);
  const open: number[] = [];
  strength.forEach((value, i) => {
    if (value < start) return;
    mask[i] = 1;
    open.push(i);
  });
  for (let i = open.pop(); i !== undefined; i = open.pop()) {
    for (const j of around(i, width, height)) {
      if (mask[j] === 1 || strength[j]! < goOn) continue;
      mask[j] = 1;
      open.push(j);
    }
  }
  return mask;
}

const AROUND = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
] as const;

/** The up to eight pixels next to pixel `i`: first those beside, above and below it, then the corners. */
export function around(i: number, width: number, height: number): number[] {
  const x = i % width;
  const y = (i - x) / width;
  const found: number[] = [];
  for (const [dx, dy] of AROUND) {
    const [nx, ny] = [x + dx, y + dy];
    if (nx >= 0 && ny >= 0 && nx < width && ny < height) found.push(ny * width + nx);
  }
  return found;
}

/**
 * Makes every line in `mask` one pixel wide (Guo–Hall thinning), slanting ones too: the better known
 * Zhang–Suen leaves those as staircases, or takes them away if they are two pixels wide. Returns a
 * new mask.
 */
export function thin(mask: Uint8Array, width: number, height: number): Uint8Array {
  const thinned = mask.slice();
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : thinned[y * width + x]!;

  /** Whether the pixel lies on the side of a line that this pass takes away. */
  function goes(i: number, pass: number): boolean {
    const x = i % width;
    const y = (i - x) / width;
    // Clockwise from the north. The second pass sees it turned by half, for the lines' other sides.
    const ring = [
      at(x, y - 1),
      at(x + 1, y - 1),
      at(x + 1, y),
      at(x + 1, y + 1),
      at(x, y + 1),
      at(x - 1, y + 1),
      at(x - 1, y),
      at(x - 1, y - 1),
    ];
    const near = (k: number) => ring[(k + pass * 4) % 8]!;
    let lines = 0;
    let before = 0;
    let after = 0;
    for (const side of [0, 2, 4, 6]) {
      const [here, corner, next] = [near(side), near(side + 1), near(side + 2)];
      if (here === 0 && (corner === 1 || next === 1)) lines += 1;
      before += here | corner;
      after += corner | next;
    }
    // Where lines meet, an end, or the middle of an area: it stays.
    const neighbours = Math.min(before, after);
    if (lines !== 1 || neighbours < 2 || neighbours > 3) return false;
    return near(6) === 0 || (near(7) === 1 && near(4) === 0 && near(5) === 0);
  }

  let left: number[] = [];
  mask.forEach((on, i) => {
    if (on === 1) left.push(i);
  });
  for (let before = -1; before !== left.length;) {
    before = left.length;
    for (const pass of [0, 1]) {
      // All of a pass are chosen first, then taken away together.
      const gone = left.filter((i) => goes(i, pass));
      for (const i of gone) thinned[i] = 0;
      left = left.filter((i) => thinned[i] === 1);
    }
  }
  return thinned;
}
