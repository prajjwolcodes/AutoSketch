// Image files for image-drop.ts, in the formats that a browser can read but not write (GIF, BMP), and
// an image of too many pixels.
import { crc32, deflateSync } from "node:zlib";
import type { Raster } from "@autosketch/shared";

const grey = ({ data }: Raster, i: number) =>
  Math.round(((data[i * 4] ?? 0) + (data[i * 4 + 1] ?? 0) + (data[i * 4 + 2] ?? 0)) / 3);

/** 24 bits per pixel, the rows from the bottom up. */
export function bmp(image: Raster): Buffer {
  const { width, height, data } = image;
  const row = Math.ceil((width * 3) / 4) * 4;
  const file = Buffer.alloc(54 + row * height);
  file.write("BM");
  file.writeUInt32LE(file.length, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(width, 18);
  file.writeInt32LE(height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [from, to] = [(y * width + x) * 4, 54 + (height - 1 - y) * row + x * 3];
      for (const channel of [0, 1, 2]) file[to + 2 - channel] = data[from + channel] ?? 0;
    }
  }
  return file;
}

/** 128 greys. Not compressed: a "clear" before every 126 pixels keeps each code at 8 bits, a byte. */
export function gif(image: Raster): Buffer {
  const { width, height } = image;
  const [CLEAR, END] = [128, 129];
  const codes: number[] = [];
  for (let i = 0; i < width * height; i++) {
    if (i % 126 === 0) codes.push(CLEAR);
    codes.push(grey(image, i) >> 1);
  }
  codes.push(END);
  const size = [width & 255, width >> 8, height & 255, height >> 8];
  const greys = Array.from({ length: 128 }, (_, i) => Math.round((i * 255) / 127));
  const parts: (string | number[])[] = [
    "GIF89a",
    [...size, 0xf6, 0, 0],
    greys.flatMap((value) => [value, value, value]),
    [0x2c, 0, 0, 0, 0, ...size, 0],
    [7],
  ];
  for (let i = 0; i < codes.length; i += 255) {
    const block = codes.slice(i, i + 255);
    parts.push([block.length, ...block]);
  }
  parts.push([0], ";");
  return Buffer.concat(
    parts.map((part) => (typeof part === "string" ? Buffer.from(part) : Buffer.from(part))),
  );
}

/** A white PNG with one bit per pixel: a small file, however many pixels it has. */
export function whitePng(width: number, height: number): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 1;
  const row = Buffer.alloc(1 + Math.ceil(width / 8), 255);
  row[0] = 0;
  const rows = Buffer.concat(Array.from({ length: height }, () => row));
  const chunk = (type: string, content: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), content]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(content.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
