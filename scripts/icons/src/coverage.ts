// How many words of the skribbl.io list AutoSketch can draw (docs/reports/coverage-m8.md,
// docs/specs/08-icon-source.md): with v1.0's Quick, Draw! matching, and with what the API ships.
// What ships is the API's own `resolveWord` over the API's data files (`Shipped`, src/shipped.ts),
// so the report and the review page agree with /api/v1/drawing word for word (T8.12).
import {
  iconKeyForms,
  normalizeWord,
  resolveCategory,
  resolveWord,
  type MatchVia,
  type WordMatch,
} from "@autosketch/shared";
import type { DenyList } from "./deny";
import type { Exclusion, IconFilter } from "./filter";
import { iconDrawing } from "./icon-drawing";
import type { IconVia } from "./match";
import type { CleanIndex, IconSet, SetConfig } from "./sets";
import type { Shipped, ShippedIcon } from "./shipped";
import type { Paint } from "./svg-body";

export type LoadedSet = { config: SetConfig; set: IconSet; index: CleanIndex };

/** One set's icon under one of a word's key forms, and whether it may be used. */
export type IconCandidate = {
  /** The set's prefix. */
  set: string;
  /** The key form it is under: the word's key, or its singular or plural (spec 08 §2). */
  name: string;
  /** The icon's real name in the set, after Iconify aliases. */
  icon: string;
  via: IconVia;
  viaAlias: boolean;
  /** It converts to a drawing within the limits (spec 08 §3). */
  drawable: boolean;
  reason?: string;
  paint?: Paint;
  /** Why the automatic filter drops it (spec 08 §2), if it does. */
  excluded?: Exclusion;
  /** On review/deny.json's icon list (spec 08 §8). */
  denied: boolean;
};

/** The icon that ships for a word: the key `resolveWord` matched, and that key's icon. */
export type ServedIcon = ShippedIcon & { key: string; via: IconVia };

export type WordResult = {
  word: string;
  /** v1.0's resolution: Quick, Draw! rules 1–5 (spec 04 §3), or null. */
  quickdraw: { category: string; via: MatchVia } | null;
  /** What ships: the API's `resolveWord` over the shipped data (spec 08 §2), or null. */
  match: WordMatch | null;
  /** The icon that ships for the word. Null unless `match` is an icon. */
  served: ServedIcon | null;
  /**
   * Every set's icon under every key form of the word, in the order the resolver tries them: the
   * forms in order, and under each the sets in order. When one can't be used (dropped, rejected),
   * the next one that can takes over. An icon under two forms is listed once, at the first.
   */
  options: IconCandidate[];
  /** The word is on review/deny.json's word list: no icon at all. */
  wordDenied: boolean;
};

export type Checks = { filter?: IconFilter; deny?: DenyList };

/** A candidate the review may still see: drawable and not dropped by the automatic filter. */
export function reviewable(candidate: IconCandidate | undefined): candidate is IconCandidate {
  return candidate !== undefined && candidate.drawable && candidate.excluded === undefined;
}

/** A candidate that may be served: reviewable and not rejected. */
export function usable(candidate: IconCandidate | undefined): candidate is IconCandidate {
  return reviewable(candidate) && !candidate.denied;
}

/** An icon draws this word in what ships. */
export function iconDrawn(result: WordResult): boolean {
  return result.served !== null;
}

/** Something draws this word in what ships: a Quick, Draw! rule or an icon. */
export function drawn(result: WordResult): boolean {
  return result.match !== null;
}

/** Icons are tried for this word: no Quick, Draw! rule 1–4 matches it (spec 08 §2). */
export function iconCase(result: WordResult): boolean {
  return result.quickdraw === null || result.quickdraw.via === "partial";
}

type Drawings = Map<string, ReturnType<typeof iconDrawing>>;

/** `WordResult.options` for one word. `drawings` caches conversions across words. */
export function iconOptions(
  word: string,
  sets: readonly LoadedSet[],
  checks: Checks = {},
  drawings: Drawings = new Map(),
): IconCandidate[] {
  const deniedIcons = new Set(checks.deny?.icons ?? []);
  const options: IconCandidate[] = [];
  const seen = new Set<string>();
  for (const { key, via } of iconKeyForms(word)) {
    for (const { config, set, index } of sets) {
      const entry = index.get(key);
      if (entry === undefined) continue;
      const id = `${config.prefix}:${entry.icon}`;
      if (seen.has(id)) continue;
      seen.add(id);
      let drawing = drawings.get(id);
      if (drawing === undefined) {
        drawing = iconDrawing(set.json, entry.icon);
        drawings.set(id, drawing);
      }
      const excluded = checks.filter?.(config.prefix, entry.icon) ?? undefined;
      options.push({
        set: config.prefix,
        name: key,
        icon: entry.icon,
        via,
        viaAlias: entry.viaAlias,
        drawable: drawing.ok,
        ...(drawing.ok ? { paint: drawing.paint } : { reason: drawing.reason }),
        ...(excluded === undefined ? {} : { excluded }),
        denied: deniedIcons.has(id),
      });
    }
  }
  return options;
}

/** Each word as `shipped` resolves it, with its icon options under these checks. */
export function analyzeWords(
  words: readonly string[],
  sets: readonly LoadedSet[],
  shipped: Shipped,
  checks: Checks = {},
): WordResult[] {
  const drawings: Drawings = new Map();
  const deniedWords = new Set(checks.deny?.words ?? []);
  return words.map((word) => {
    const { categories, aliases } = shipped.data;
    const quickdraw = resolveCategory(word, categories, aliases);
    const match = resolveWord(word, shipped.data);
    let served: ServedIcon | null = null;
    if (match?.source === "icons") {
      const icon = shipped.iconOf(match.key);
      if (icon === undefined) throw new Error(`${word}: key ${match.key} is served by no bucket`);
      const via = iconKeyForms(word).find((form) => form.key === match.key)?.via ?? "exact";
      served = { ...icon, key: match.key, via };
    }
    return {
      word,
      quickdraw,
      match,
      served,
      options: iconOptions(word, sets, checks, drawings),
      wordDenied: deniedWords.has(normalizeWord(word)),
    };
  });
}

/** The keys `build-data` leaves out for the deny list's words (spec 08 §4). */
export function deniedKeys(deny: DenyList): Set<string> {
  return new Set(deny.words.map((word) => word.replace(/ /g, "-")));
}

/**
 * The options a word can fall through, for the review page: those it could use if nothing were
 * rejected. Leaves out icons under a key `build-data` drops for another word on the deny list.
 */
export function fallThrough(result: WordResult, deny: DenyList): IconCandidate[] {
  const own = normalizeWord(result.word).replace(/ /g, "-");
  const dropped = deniedKeys(deny);
  return result.options.filter(
    (option) => reviewable(option) && (option.name === own || !dropped.has(option.name)),
  );
}

/**
 * The icon the options give under these checks: the first one usable, none for a denied word or
 * one icons aren't tried for. With the checks `build-data` used, this is what ships.
 */
export function expectedIcon(result: WordResult, deny: DenyList): string | null {
  if (!iconCase(result) || result.wordDenied) return null;
  const first = fallThrough(result, deny).find(usable);
  return first === undefined ? null : `${first.set}:${first.icon}`;
}

/**
 * Words whose shipped icon isn't the one the options give: the data in apps/api is older than the
 * sets, the filter or review/deny.json, and `build-data` needs running. Empty when they agree.
 */
export function disagreements(
  results: readonly WordResult[],
  deny: DenyList,
): { word: string; ships: string | null; expected: string | null }[] {
  return results.flatMap((result) => {
    const ships = result.served === null ? null : `${result.served.set}:${result.served.icon}`;
    const expected = expectedIcon(result, deny);
    return ships === expected ? [] : [{ word: result.word, ships, expected }];
  });
}

/** P(at least one of `k` distinct words drawn uniformly from `n` is among `d` drawable ones). */
export function atLeastOne(n: number, d: number, k: number): number {
  if (k > n) return d > 0 ? 1 : 0;
  // 1 − C(n−d, k) / C(n, k), as a running product to stay in floating-point range.
  let none = 1;
  for (let i = 0; i < k; i++) none *= Math.max(0, n - d - i) / (n - i);
  return 1 - none;
}
