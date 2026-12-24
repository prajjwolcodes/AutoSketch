// A scene as a small picture for the colour review (docs/specs/11-scene-recipes.md §9a): a PNG of about
// 2 KB, so that thousands fit in one page. The colours stay the palette's own.
import type { GameCanvas } from "@autosketch/shared";
import { crc32, deflateSync } from "node:zlib";

/** The canvas's pixels per pixel of the picture, each way: 800×600 becomes 200×150. */
export const SHRINK = 4;
/** In how many steps a line's black darkens a pixel that it covers in part. */
const STEPS = 4;

/** An RGB colour as one number. */
type Colour = number;

/** Each block of pixels becomes one: its commonest colour, darker by as much of it as is black. */
export function shrink({ width, height, data }: GameCanvas): {
  width: number;
  height: number;
  pixels: Colour[];
} {
  const [w, h] = [Math.floor(width / SHRINK), Math.floor(height / SHRINK)];
  const pixels: Colour[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let black = 0;
      const counts = new Map<Colour, number>();
      for (let dy = 0; dy < SHRINK; dy++) {
        for (let dx = 0; dx < SHRINK; dx++) {
          const at = ((y * SHRINK + dy) * width + x * SHRINK + dx) * 4;
          const colour = (data[at]! << 16) | (data[at + 1]! << 8) | data[at + 2]!;
          if (colour === 0) black += 1;
          else counts.set(colour, (counts.get(colour) ?? 0) + 1);
        }
      }
      let commonest = 0;
      for (const [colour, count] of counts) {
        if (count > (counts.get(commonest) ?? 0)) commonest = colour;
      }
      const light = 1 - Math.round((black / SHRINK ** 2) * STEPS) / STEPS;
      const part = (shift: number) => Math.round(((commonest >> shift) & 255) * light) << shift;
      pixels.push(part(16) | part(8) | part(0));
    }
  }
  return { width: w, height: h, pixels };
}

/** The scene as a PNG with a palette. */
export function thumbnail(canvas: GameCanvas): Buffer {
  const { width, height, pixels } = shrink(canvas);
  const palette = [...new Set(pixels)];
  if (palette.length > 256) throw new Error(`${palette.length} colours don't fit in a palette`);
  const places = new Map(palette.map((colour, i) => [colour, i]));
  // Two pixels to a byte if 16 colours do.
  const depth = palette.length <= 16 ? 4 : 8;
  const row = 1 + Math.ceil((width * depth) / 8);
  const lines = Buffer.alloc(row * height);
  pixels.forEach((colour, i) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    const place = places.get(colour) ?? 0;
    const at = y * row + 1 + (depth === 8 ? x : x >> 1);
    lines[at]! |= depth === 8 || x % 2 === 1 ? place : place << 4;
  });
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([depth, 3], 8);
  const colours = palette.flatMap((colour) => [colour >> 16, (colour >> 8) & 255, colour & 255]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("PLTE", Buffer.from(colours)),
    chunk("IDAT", deflateSync(lines, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const [size, check] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(data.length);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, check]);
}
