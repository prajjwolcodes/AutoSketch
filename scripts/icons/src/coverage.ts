// How many words of the skribbl.io list AutoSketch can draw (docs/reports/coverage-m9.md,
// docs/specs/08-icon-source.md): with v1.0's Quick, Draw! matching, and with what the API ships.
// What ships is the API's own `resolveWord` over the API's data files (`Shipped`, src/shipped.ts),
// so the report and the review page agree with /api/v1/drawing word for word (T8.12).
import {
  iconAliasTargets,
  iconKeyForms,
  isRejected,
  resolveWord,
  type QuickDrawVia,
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

/** One set's icon under one of a word's keys, and whether it may be used. */
export type IconCandidate = {
  /** The set's prefix. */
  set: string;
  /** The key it is under: the word's, its singular or plural (spec 08 §2), or an alias's target. */
  name: string;
  /** The icon's real name in the set, after Iconify aliases. */
  icon: string;
  via: IconVia;
  /** The set has the name as an Iconify alias of the icon. */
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
  /**
   * What Quick, Draw! alone gives the word: `resolveWord` without any icons (spec 04 §3's rules
   * 1–5), or null. Also for a rejected word: what it had before.
   */
  quickdraw: { category: string; via: QuickDrawVia } | null;
  /** What ships: the API's `resolveWord` over the shipped data (spec 08 §2), or null. */
  match: WordMatch | null;
  /** The icon that ships for the word. Null unless `match` is an icon. */
  served: ServedIcon | null;
  /**
   * Every set's icon under every key of the word, in the order the resolver tries them: the word's
   * forms in order, then its aliases' targets, and under each the sets in order. When one can't be
   * used (dropped, rejected), the next one that can takes over. An icon under two keys is listed
   * once, at the first the filter lets it through for.
   */
  options: IconCandidate[];
  /** The word, or the one it is the plural of, is on the deny list's word list: nothing draws it. */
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

/**
 * `WordResult.options` for one word, whose icon aliases point to `targets`. `drawings` caches
 * conversions across words.
 */
export function iconOptions(
  word: string,
  sets: readonly LoadedSet[],
  checks: Checks = {},
  drawings: Drawings = new Map(),
  targets: readonly string[] = [],
): IconCandidate[] {
  const deniedIcons = new Set(checks.deny?.icons ?? []);
  const options: IconCandidate[] = [];
  const keys: { key: string; via: IconVia }[] = [
    ...iconKeyForms(word),
    ...targets.map((key) => ({ key, via: "alias" as const })),
  ];
  for (const { key, via } of keys) {
    for (const { config, set, index } of sets) {
      const entry = index.get(key);
      if (entry === undefined) continue;
      const id = `${config.prefix}:${entry.icon}`;
      let drawing = drawings.get(id);
      if (drawing === undefined) {
        drawing = iconDrawing(set.json, entry.icon);
        drawings.set(id, drawing);
      }
      const excluded = checks.filter?.(config.prefix, entry.icon, key) ?? undefined;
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
  // Once per icon. The filter can pass it under one name and not another (data/allow.json).
  return options.filter((option) => {
    const same = options.filter((o) => o.set === option.set && o.icon === option.icon);
    return option === (same.find((o) => o.excluded === undefined) ?? same[0]);
  });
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
  /** The same resolver with no icon to serve and no word rejected. */
  const quickdrawOnly = {
    ...shipped.data,
    icons: { keys: new Set<string>() },
    deniedWords: new Set<string>(),
  };
  return words.map((word) => {
    const without = resolveWord(word, quickdrawOnly);
    const match = resolveWord(word, shipped.data);
    let served: ServedIcon | null = null;
    if (match?.source === "icons") {
      const [first] = shipped.iconsOf(match.key);
      if (first === undefined) throw new Error(`${word}: key ${match.key} is served by no bucket`);
      const form = iconKeyForms(word).find(({ key }) => key === match.key);
      const via = match.via === "icon-alias" ? "alias" : (form?.via ?? "exact");
      served = { set: first.set, icon: first.icon, key: match.key, via };
    }
    const targets = iconAliasTargets(word, shipped.data.iconAliases);
    return {
      word,
      quickdraw:
        without?.source === "quickdraw" ? { category: without.category, via: without.via } : null,
      match,
      served,
      options: iconOptions(word, sets, checks, drawings, targets),
      wordDenied: isRejected(word, deniedWords),
    };
  });
}

/**
 * What draws a word, as text: `<set>:<icon>` for the icon a turn starts with, or
 * `quickdraw:<category>`.
 */
export type Answer = string;

/** What ships for the word, or null for nothing. */
export function shippedAnswer({ match, served }: WordResult): Answer | null {
  if (served !== null) return `${served.set}:${served.icon}`;
  return match?.source === "quickdraw" ? `quickdraw:${match.category}` : null;
}

/**
 * What the word should draw under these checks: nothing if it is rejected; else the first usable
 * icon, unless Quick, Draw!'s rules 1–4 match the word; else what Quick, Draw! gives. With the
 * checks `build-data` used, this is what ships.
 */
export function expectedAnswer(result: WordResult): Answer | null {
  if (result.wordDenied) return null;
  if (iconCase(result)) {
    const first = result.options.find(usable);
    if (first !== undefined) return `${first.set}:${first.icon}`;
  }
  return result.quickdraw === null ? null : `quickdraw:${result.quickdraw.category}`;
}

/**
 * Words whose shipped answer isn't the one the options give: the data in apps/api is older than the
 * sets, the filter or review/deny.json, and `build-data` needs running. Empty when they agree.
 */
export function disagreements(
  results: readonly WordResult[],
): { word: string; ships: Answer | null; expected: Answer | null }[] {
  return results.flatMap((result) => {
    const ships = shippedAnswer(result);
    const expected = expectedAnswer(result);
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
