// The areas that an outline leaves between its lines (docs/specs/11-scene-recipes.md §5): what a
// recipe's fills name by size, "largest", "2nd", "3rd", and where to press to fill one.
//
// Indexes stay inside their arrays by construction; hence the `!`s.
import type { Point } from "../drawing";
import type { Raster } from "../image/paper";
import type { Rgb } from "./palette";

/** An area of one colour, its pixels joined up, down, left or right. */
export type Region = {
  /** It reaches the canvas's edge: no ink closes it in. */
  open: boolean;
  /** In pixels. */
  area: number;
  /** Its pixel farthest from any ink: the safest place to press. */
  point: Point;
  /** How far that is from the nearest ink, in steps up, down, left and right. */
  depth: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export type Regions = {
  /** Largest first; of two as large, the one met first from the top left. */
  regions: Region[];
  /** Per pixel, its region's place in `regions`, or -1 where the colour is another. */
  at: Int32Array;
};

/** Every area of the colour `paper`, closed or open. */
export function regionsOf({ width, height, data }: Raster, paper: Rgb): Regions {
  const count = width * height;
  // Whole-canvas loops: written plainly, because they run many times per scene.
  const depth = new Int32Array(count);
  const [red, green, blue] = paper;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const p = i * 4;
      if (data[p] !== red || data[p + 1] !== green || data[p + 2] !== blue) continue;
      const left = x === 0 ? 0 : depth[i - 1]!;
      const above = y === 0 ? 0 : depth[i - width]!;
      depth[i] = (left < above ? left : above) + 1;
    }
  }
  for (let y = height - 1, i = count - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--, i--) {
      const own = depth[i]!;
      if (own === 0) continue;
      const right = x === width - 1 ? 1 : depth[i + 1]! + 1;
      const below = y === height - 1 ? 1 : depth[i + width]! + 1;
      const nearest = right < below ? right : below;
      if (nearest < own) depth[i] = nearest;
    }
  }

  const at = new Int32Array(count).fill(-1);
  const queue = new Int32Array(count);
  const found: { region: Region; label: number }[] = [];
  let label = 0;
  let end = 0;
  const add = (i: number) => {
    if (depth[i] === 0 || at[i] !== -1) return;
    at[i] = label;
    queue[end++] = i;
  };
  for (let start = 0; start < count; start++) {
    if (depth[start] === 0 || at[start] !== -1) continue;
    end = 0;
    add(start);
    let deepest = start;
    let [minX, minY, maxX, maxY] = [width, height, -1, -1];
    for (let next = 0; next < end; next++) {
      const i = queue[next]!;
      const x = i % width;
      const y = (i - x) / width;
      if (depth[i]! > depth[deepest]!) deepest = i;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0) add(i - 1);
      if (x < width - 1) add(i + 1);
      if (y > 0) add(i - width);
      if (y < height - 1) add(i + width);
    }
    const open = minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1;
    const point = { x: deepest % width, y: Math.floor(deepest / width) };
    const region = { open, area: end, point, depth: depth[deepest]!, minX, minY, maxX, maxY };
    found.push({ region, label });
    label += 1;
  }

  found.sort((a, b) => b.region.area - a.region.area || a.label - b.label);
  const placeOf = new Int32Array(label);
  found.forEach(({ label: old }, place) => (placeOf[old] = place));
  for (let i = 0; i < count; i++) if (at[i] !== -1) at[i] = placeOf[at[i]!]!;
  return { regions: found.map(({ region }) => region), at };
}
