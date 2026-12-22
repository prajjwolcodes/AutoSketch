// Draws the extension's icons (spec 05 §1): a rounded square with a white scribble, green while the
// switch is ON and grey while it is OFF, at 16, 32, 48 and 128 px. Writes public/icon/<size>.png
// (the manifest's icons, found by WXT) and public/icon-off/<size>.png (the toolbar's grey state).
// Also writes store/icon-128.png, the store listing's icon (T7.3): the Chrome Web Store asks for the
// artwork at 96×96 inside 16 px of transparent padding.
// Run with `pnpm --filter extension icons` after changing the design; the PNGs are committed.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const SIZES = [16, 32, 48, 128];
const VARIANTS = { icon: [34, 197, 94], "icon-off": [156, 163, 175] } as const; // #22c55e, #9ca3af
/** The scribble, in units of the icon's size: a wave from bottom left to top right. */
const PATH = [
  [0.22, 0.66],
  [0.36, 0.42],
  [0.5, 0.62],
  [0.64, 0.38],
  [0.78, 0.56],
] as const;
const LINE_WIDTH = 0.11;
const CORNER = 0.22;
/** Samples per pixel along each axis, for anti-aliasing. */
const SAMPLES = 4;

const publicDir = fileURLToPath(new URL("../public/", import.meta.url));
const storeDir = fileURLToPath(new URL("../store/", import.meta.url));
const STORE_ICON = { artwork: 96, padding: 16 } as const;

for (const [name, background] of Object.entries(VARIANTS)) {
  await mkdir(`${publicDir}${name}`, { recursive: true });
  for (const size of SIZES) {
    await writeFile(`${publicDir}${name}/${size}.png`, png(size, draw(size, background)));
  }
}
await mkdir(storeDir, { recursive: true });
const storeSize = STORE_ICON.artwork + 2 * STORE_ICON.padding;
await writeFile(
  `${storeDir}icon-${storeSize}.png`,
  png(
    storeSize,
    padded(draw(STORE_ICON.artwork, VARIANTS.icon), STORE_ICON.artwork, STORE_ICON.padding),
  ),
);
console.log(
  `icons written to ${publicDir}icon/, ${publicDir}icon-off/ and ${storeDir}icon-${storeSize}.png`,
);

function draw(size: number, background: readonly number[]): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inside = 0;
      let line = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const u = (x + (sx + 0.5) / SAMPLES) / size;
          const v = (y + (sy + 0.5) / SAMPLES) / size;
          if (!inRoundedSquare(u, v)) continue;
          inside++;
          if (distanceToPath(u, v) <= LINE_WIDTH / 2) line++;
        }
      }
      const total = SAMPLES * SAMPLES;
      const i = (y * size + x) * 4;
      // White where the line is, the background color elsewhere, alpha from the square's coverage.
      const white = inside === 0 ? 0 : line / inside;
      for (let c = 0; c < 3; c++) {
        rgba[i + c] = Math.round(255 * white + (background[c] ?? 0) * (1 - white));
      }
      rgba[i + 3] = Math.round((255 * inside) / total);
    }
  }
  return rgba;
}

/** `rgba` (size × size) inside `pad` transparent pixels on every side. */
function padded(rgba: Uint8Array, size: number, pad: number): Uint8Array {
  const out = size + 2 * pad;
  const result = new Uint8Array(out * out * 4);
  for (let y = 0; y < size; y++) {
    result.set(rgba.subarray(y * size * 4, (y + 1) * size * 4), ((y + pad) * out + pad) * 4);
  }
  return result;
}

function inRoundedSquare(u: number, v: number): boolean {
  const dx = Math.max(CORNER - u, u - (1 - CORNER), 0);
  const dy = Math.max(CORNER - v, v - (1 - CORNER), 0);
  return dx * dx + dy * dy <= CORNER * CORNER;
}

function distanceToPath(u: number, v: number): number {
  let best = Infinity;
  for (let k = 1; k < PATH.length; k++) {
    const [ax, ay] = PATH[k - 1]!;
    const [bx, by] = PATH[k]!;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((u - ax) * (bx - ax) + (v - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2),
      ),
    );
    best = Math.min(best, Math.hypot(u - (ax + t * (bx - ax)), v - (ay + t * (by - ay))));
  }
  return best;
}

/** A minimal PNG: 8-bit RGBA, no filtering, one IDAT chunk. */
function png(size: number, rgba: Uint8Array): Buffer {
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    rows[y * (size * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(rows, y * (size * 4 + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // bit depth 8, RGBA, deflate, no filter method, no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
