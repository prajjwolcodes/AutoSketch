// Reading the game's canvas: is it blank, and what would a fill colour (spec 11 §5)?
import type { Raster } from "@autosketch/shared";

/** The canvas's pixels as they are now; null if they can't be read. */
export function readCanvas(canvas: HTMLCanvasElement): Raster | null {
  try {
    const { width, height } = canvas;
    const data = canvas.getContext("2d")?.getImageData(0, 0, width, height).data;
    return data === undefined ? null : { width, height, data };
  } catch {
    return null;
  }
}
