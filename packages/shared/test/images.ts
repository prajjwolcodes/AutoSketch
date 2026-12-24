// What the tracer's tests read: the PNG files in images/, and a small copy of an image as the
// extension makes one with a canvas.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pngjs from "pngjs";
import { smallCopySize, type ImageDetail } from "../src/image/levels";
import type { Raster } from "../src/image/paper";

export function readPng(name: string): Raster {
  const file = join(import.meta.dirname, "images", `${name}.png`);
  const { width, height, data } = pngjs.PNG.sync.read(readFileSync(file));
  return { width, height, data: new Uint8ClampedArray(data) };
}

/** Each pixel becomes the mean of the area it covers; see-through ones count for their share only. */
export function smallCopy(image: Raster, detail: ImageDetail): Raster {
  const { width, height } = smallCopySize(image.width, image.height, detail);
  const data = new Uint8ClampedArray(width * height * 4);
  const columns = shares(image.width, width);
  const rows = shares(image.height, height);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const sum = [0, 0, 0, 0] as [number, number, number, number]; // red, green, blue, alpha
      let area = 0;
      for (const [y, down] of rows[row]!) {
        for (const [x, across] of columns[column]!) {
          const at = (y * image.width + x) * 4;
          const share = down * across;
          const alpha = (image.data[at + 3]! / 255) * share;
          area += share;
          sum[3] += alpha;
          for (const channel of [0, 1, 2] as const)
            sum[channel] += image.data[at + channel]! * alpha;
        }
      }
      const [red, green, blue, alpha] = sum;
      const solid = alpha || 1;
      data.set(
        [red / solid, green / solid, blue / solid, (alpha / area) * 255],
        (row * width + column) * 4,
      );
    }
  }
  return { width, height, data };
}

/** For each of `to` pixels in a row: the ones of `from` that it covers, each with its share. */
function shares(from: number, to: number): [index: number, share: number][][] {
  return Array.from({ length: to }, (_, i) => {
    const [start, end] = [(i * from) / to, ((i + 1) * from) / to];
    const covered: [number, number][] = [];
    for (let k = Math.floor(start); k < Math.min(from, Math.ceil(end)); k++) {
      const share = Math.min(end, k + 1) - Math.max(start, k);
      if (share > 1e-9) covered.push([k, share]);
    }
    return covered;
  });
}
