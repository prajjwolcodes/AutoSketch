// How much of an image is drawn (docs/specs/09-image-fallback.md §4): the three levels, and the
// size an image is shrunk to before it is traced.

export type ImageDetail = "low" | "medium" | "high";

export type DetailLevel = {
  /** The small copy's longer side, in px. */
  side: number;
  /** A line starts at a pixel this much darker than what is around it, in steps of 255 … */
  start: number;
  /** … and goes on while the pixels stay this much darker. */
  goOn: number;
  /** Shorter lines go; like `gap`, a share of the small copy's longer side. */
  shortest: number;
  maxLines: number;
  maxDots: number;
  /** Line ends this close are joined. */
  gap: number;
};

/** Spec 09 §4's table. Changing a number means repeating the comparison of its §5. */
export const DETAIL_LEVELS: Readonly<Record<ImageDetail, Readonly<DetailLevel>>> = {
  low: { side: 128, start: 7, goOn: 3, shortest: 0.1, maxLines: 20, maxDots: 4, gap: 0.025 },
  medium: { side: 240, start: 5, goOn: 2, shortest: 0.05, maxLines: 50, maxDots: 8, gap: 0.02 },
  high: { side: 320, start: 4, goOn: 1.6, shortest: 0.03, maxLines: 100, maxDots: 16, gap: 0.015 },
};
export const DEFAULT_IMAGE_DETAIL: ImageDetail = "medium";

/** Free space around a traced image, as `fitStrokes` takes it: less than usual, for the detail. */
export const IMAGE_MARGIN_RATIO = 0.06;

/** An image smaller than this is enlarged to it, but no further: beyond, a tiny icon falls apart. */
const SMALLEST_SIDE = 128;

/**
 * The size of the copy that is traced, in whole px: the level's longer side, but no more than the
 * image's own or `SMALLEST_SIDE`, whichever is larger. `scalable` (an SVG): always the level's.
 */
export function smallCopySize(
  width: number,
  height: number,
  detail: ImageDetail,
  { scalable = false }: { scalable?: boolean } = {},
): { width: number; height: number } {
  const longer = Math.max(width, height);
  const { side } = DETAIL_LEVELS[detail];
  const scale = (scalable ? side : Math.min(side, Math.max(SMALLEST_SIDE, longer))) / longer;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
