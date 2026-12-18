// Spec 04 §2 step 5: choose which scored candidates a category keeps.
import type { DrawingSize } from "./filter";
import { pickTop } from "./score";

/** Candidates scoring at least this are eligible for the varied pick. */
export const MIN_ELIGIBLE_SCORE = 0.5;
/** How many drawings each category keeps. */
export const KEEP = 30;

/** One stroke-count group of eligible candidates, and the slots it was given. */
export type GroupSlots = { strokes: number; eligible: number; slots: number };

export type Selection<T> = {
  chosen: T[];
  /** Candidates with score ≥ minScore. */
  eligible: number;
  /** "proportional" when enough were eligible, otherwise the "top-score" fallback. */
  method: "proportional" | "top-score";
  /** Per stroke count, ascending: eligible candidates and slots given. Empty for "top-score". */
  groups: GroupSlots[];
};

/**
 * With at least `keep` eligible candidates (score ≥ `minScore`): group them by stroke count, give
 * each group slots in proportion to its size (`allocateSlots`), and fill each group's slots with a
 * random pick from it, using an RNG seeded from the category name. Otherwise: the top `keep` by score.
 * Deterministic: the same category and candidates (in the same order) always give the same choice.
 * `chosen` lists the picks by ascending stroke count.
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
    return {
      chosen: pickTop(scored, keep),
      eligible: eligible.length,
      method: "top-score",
      groups: [],
    };
  }

  const byStrokes = new Map<number, T[]>();
  for (const c of eligible) {
    const group = byStrokes.get(c.size.strokes);
    if (group) group.push(c);
    else byStrokes.set(c.size.strokes, [c]);
  }
  const groups = allocateSlots(
    [...byStrokes].map(([strokes, items]) => ({ strokes, eligible: items.length })),
    keep,
  );
  // Shuffle each group in ascending stroke order, so the RNG is used in a fixed order, and take its
  // first `slots`.
  const random = mulberry32(fnv1a32(category));
  const chosen = groups.flatMap(({ strokes, slots }) =>
    shuffle(byStrokes.get(strokes) ?? [], random).slice(0, slots),
  );
  return { chosen, eligible: eligible.length, method: "proportional", groups };
}

/**
 * Splits `keep` slots between stroke-count groups in proportion to their eligible counts, at least 1
 * per group, totalling exactly `keep` (spec 04 §2 step 5):
 * 1. A group whose proportional share is below 1 gets exactly 1 slot. The other groups share the
 *    remaining slots in proportion to their counts; repeat until every remaining share is ≥ 1.
 * 2. Largest remainder: each remaining group gets the whole part of its share; the slots left over go
 *    one each to the largest fractional parts (ties: the larger group, then the fewer strokes).
 * No group gets more slots than it has candidates. Shares are compared as exact integer fractions.
 * Returns the groups in ascending stroke order.
 */
export function allocateSlots(
  groups: readonly { strokes: number; eligible: number }[],
  keep: number,
): GroupSlots[] {
  const total = groups.reduce((sum, g) => sum + g.eligible, 0);
  if (groups.some((g) => !Number.isInteger(g.eligible) || g.eligible < 1)) {
    throw new RangeError("every group needs a positive whole number of eligible candidates");
  }
  if (groups.length > keep || total < keep) {
    throw new RangeError(
      `cannot give ${groups.length} groups holding ${total} candidates one slot each ` +
        `out of exactly ${keep}`,
    );
  }

  const sorted = [...groups].sort((a, b) => a.strokes - b.strokes);
  const atMinimum = new Set<(typeof sorted)[number]>();
  let seats = keep;
  let pool = total;
  // Step 1. A share is seats × eligible / pool, so "below 1" is seats × eligible < pool.
  for (;;) {
    const below = sorted.filter((g) => !atMinimum.has(g) && g.eligible * seats < pool);
    if (below.length === 0) break;
    for (const g of below) {
      atMinimum.add(g);
      seats -= 1;
      pool -= g.eligible;
    }
  }

  // Step 2, on the groups not held at the minimum.
  const rest = sorted
    .filter((g) => !atMinimum.has(g))
    .map((g) => ({
      group: g,
      whole: Math.floor((g.eligible * seats) / pool),
      remainder: (g.eligible * seats) % pool, // fractional part × pool
    }));
  // Fewer than rest.length: the fractional parts are each < 1 and add up to this whole number.
  const leftover = seats - rest.reduce((sum, r) => sum + r.whole, 0);
  const extra = new Set(
    [...rest]
      .sort(
        (a, b) =>
          b.remainder - a.remainder ||
          b.group.eligible - a.group.eligible ||
          a.group.strokes - b.group.strokes,
      )
      .slice(0, leftover)
      .map((r) => r.group),
  );

  const wholeOf = new Map(rest.map((r) => [r.group, r.whole]));
  return sorted.map((g) => ({
    strokes: g.strokes,
    eligible: g.eligible,
    slots: atMinimum.has(g) ? 1 : (wholeOf.get(g) ?? 0) + (extra.has(g) ? 1 : 0),
  }));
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
