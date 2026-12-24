// An image turned into lines (docs/specs/09-image-fallback.md §4): pixels in, strokes out. No DOM,
// and the same result every time. The caller makes the small copy (step 1, `smallCopySize`).
import type { Stroke } from "../drawing";
import { rdpSimplify } from "../strokes/simplify";
import { findDots } from "./dots";
import { darkerThanAround, keepLines, thin } from "./edges";
import { DETAIL_LEVELS, type ImageDetail } from "./levels";
import { followLines, joinEnds, lineLength, reachLines, smooth } from "./lines";
import { onPaper, type Raster } from "./paper";

/** Points this near to a straight line between their neighbours go, in px of the small copy. */
const SIMPLIFY_EPSILON = 0.7;

/**
 * The image's lines, longest first, then its dots, in px of the raster: ready for `fitStrokes`. None
 * for an image without an edge, such as one flat color. The raster isn't changed.
 */
export function traceImage(raster: Raster, detail: ImageDetail): Stroke[] {
  const { width, height } = raster;
  const level = DETAIL_LEVELS[detail];
  const side = Math.max(width, height);
  const gap = side * level.gap;

  const strength = darkerThanAround(onPaper(raster), width, height);
  const mask = keepLines(strength, width, height, level.start, level.goOn);
  const found = followLines(thin(mask, width, height), width, height).filter((l) => l.length > 2);
  const lines = reachLines(joinEnds(found, gap), width, height, gap)
    .map(smooth)
    .map((line) => ({ line, length: lineLength(line) }))
    .filter(({ length }) => length >= side * level.shortest)
    .sort((a, b) => b.length - a.length)
    .slice(0, level.maxLines)
    .map(({ line }) => line);
  const dots = findDots(mask, strength, width, height, lines, level);

  return [...lines, ...dots].map((line) => {
    const points = rdpSimplify(line, SIMPLIFY_EPSILON);
    return [points.map(({ x }) => x), points.map(({ y }) => y)];
  });
}
