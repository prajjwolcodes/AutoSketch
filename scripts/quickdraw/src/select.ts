// Spec 04 §2 step 5: choose which scored candidates a category keeps.
import type { DrawingSize } from "./filter";
import { pickTop } from "./score";

/** Candidates scoring at least this are eligible for the varied pick. */
export const MIN_ELIGIBLE_SCORE = 0.5;
/** How many drawings each category keeps. */
export const KEEP = 30;

export type Selection<T> = {
  chosen: T[];
  /** Candidates with score ≥ minScore. */
  eligible: number;
  /** "round-robin" when enough were eligible, otherwise the "top-score" fallback. */
  method: "round-robin" | "top-score";
};

/**
 * With at least `keep` eligible candidates (score ≥ `minScore`): group them by stroke count, shuffle
 * each group and the order of the groups with an RNG seeded from the category name, then take one
 * from each group in turn until `keep` are chosen. Otherwise: the top `keep` by score.
 * Deterministic: the same category and candidates (in the same order) always give the same choice.
 */
export function selectDrawings<T extends { size: DrawingSize; score: number }>(
  scored: readonly T[],
  category: string,
  { keep = KEEP, minScore = MIN_ELIGIBLE_SCORE }: { keep?: number; minScore?: number } = {},
): Selection<T> {
  if (!Number.isInteger(keep) || keep < 1) {
    throw new RangeError(`keep must be a positive integer, got ${keep}`);
  }
  const eligible = scored.filter((c) => c.score >= minScore);
  if (eligible.length < keep) {
    return { chosen: pickTop(scored, keep), eligible: eligible.length, method: "top-score" };
  }

  const random = mulberry32(fnv1a32(category));
  const byStrokes = new Map<number, T[]>();
  for (const c of eligible) {
    const group = byStrokes.get(c.size.strokes);
    if (group) group.push(c);
    else byStrokes.set(c.size.strokes, [c]);
  }
  // Shuffle each group (in ascending stroke order, so the RNG is used in a fixed order), then the
  // order in which groups take turns.
  const groups = shuffle(
    [...byStrokes.entries()].sort(([a], [b]) => a - b).map(([, items]) => shuffle(items, random)),
    random,
  );

  const chosen: T[] = [];
  for (let round = 0; chosen.length < keep; round++) {
    for (const group of groups) {
      const item = group[round];
      if (item === undefined) continue; // this group has run out
      chosen.push(item);
      if (chosen.length === keep) break;
    }
  }
  return { chosen, eligible: eligible.length, method: "round-robin" };
}

/** 32-bit FNV-1a hash of the UTF-8 bytes of `text`. */
export function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle into a new array. */
function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!]; // i, j are in range
  }
  return result;
}
