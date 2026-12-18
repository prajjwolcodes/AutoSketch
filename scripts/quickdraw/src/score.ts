// Spec 04 §2 step 4: score each candidate relative to its own category's typical drawing.
import type { DrawingSize } from "./filter";

/** Median and interquartile range of one measure (strokes or points) over a category's candidates. */
export type Spread = { median: number; iqr: number };
export type CategoryStats = { strokes: Spread; points: Spread };

/** The IQR never goes below this, so a category where every drawing has the same count can't divide by 0. */
export const MIN_IQR = 1;

/**
 * Quantile `p` (0..1) of ascending `sorted` values, by linear interpolation between the closest ranks
 * (numpy's default, Excel's PERCENTILE.INC).
 */
export function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) throw new RangeError("quantile of an empty list");
  const h = (sorted.length - 1) * p;
  const lower = Math.floor(h);
  const low = sorted[lower]!; // in range: 0 <= lower <= length - 1
  const high = sorted[Math.min(lower + 1, sorted.length - 1)]!;
  return low + (h - lower) * (high - low);
}

function spread(values: readonly number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: quantile(sorted, 0.5),
    iqr: Math.max(MIN_IQR, quantile(sorted, 0.75) - quantile(sorted, 0.25)),
  };
}

export function categoryStats(sizes: readonly DrawingSize[]): CategoryStats {
  return {
    strokes: spread(sizes.map((s) => s.strokes)),
    points: spread(sizes.map((s) => s.points)),
  };
}

/**
 * `1 − mean(|strokes − median| / IQR, |points − median| / IQR)`, clamped to [0, 1]:
 * 1 for a drawing at both medians, falling to 0 once it is on average one IQR away.
 */
export function scoreDrawing({ strokes, points }: DrawingSize, stats: CategoryStats): number {
  const strokeDistance = Math.abs(strokes - stats.strokes.median) / stats.strokes.iqr;
  const pointDistance = Math.abs(points - stats.points.median) / stats.points.iqr;
  return Math.min(1, Math.max(0, 1 - (strokeDistance + pointDistance) / 2));
}

/** Scores every candidate against the stats of the whole set. Returns `stats: null` for no candidates. */
export function scoreCandidates<T extends { size: DrawingSize }>(
  candidates: readonly T[],
): { stats: CategoryStats | null; scored: Array<T & { score: number }> } {
  if (candidates.length === 0) return { stats: null, scored: [] };
  const stats = categoryStats(candidates.map((c) => c.size));
  return { stats, scored: candidates.map((c) => ({ ...c, score: scoreDrawing(c.size, stats) })) };
}

/** The `n` highest scores, best first; equal scores keep their input (file) order. */
export function pickTop<T extends { score: number }>(items: readonly T[], n: number): T[] {
  return [...items].sort((a, b) => b.score - a.score).slice(0, n);
}
