// How many words of the skribbl.io list AutoSketch can draw: today (Quick, Draw! with aliases),
// and with icons (docs/reports/coverage-m8.md, docs/specs/08-icon-source.md).
import { normalizeWord, resolveCategory, type AliasTable, type MatchVia } from "@autosketch/shared";
import type { DenyList } from "./deny";
import type { Exclusion, IconFilter } from "./filter";
import { iconDrawing } from "./icon-drawing";
import { findIcon, type IconVia } from "./match";
import type { CleanIndex, IconSet, SetConfig } from "./sets";
import type { Paint } from "./svg-body";

export type LoadedSet = { config: SetConfig; set: IconSet; index: CleanIndex };

/** One set's icon for a word, and whether it may be used. */
export type IconCandidate = {
  /** The clean name that matched the word. */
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

export type WordResult = {
  word: string;
  /** Today's resolution (spec 04 §3), or null. */
  quickdraw: { category: string; via: MatchVia } | null;
  /** Per set prefix, the set's icon for the word, if it has one. */
  icons: Record<string, IconCandidate>;
  /** The word is on review/deny.json's word list: no icon at all. */
  wordDenied: boolean;
  /**
   * The set whose icon would be served: the first, in set order, whose icon is drawable, not
   * excluded and not denied. Null if there is none or the word is denied.
   */
  chosen: string | null;
};

export type Checks = { filter?: IconFilter; deny?: DenyList };

/** A candidate the review may still see: drawable and not dropped by the automatic filter. */
export function reviewable(candidate: IconCandidate | undefined): candidate is IconCandidate {
  return candidate !== undefined && candidate.drawable && candidate.excluded === undefined;
}

/** A candidate that would be served, unless its word is denied. */
export function usable(candidate: IconCandidate | undefined): candidate is IconCandidate {
  return reviewable(candidate) && !candidate.denied;
}

/** Icons draw this word in the new resolution order: no Quick, Draw! rule 1–4 match (spec 08 §2). */
export function iconDrawn(result: WordResult): boolean {
  return (
    result.chosen !== null && (result.quickdraw === null || result.quickdraw.via === "partial")
  );
}

export function analyzeWords(
  words: readonly string[],
  categories: readonly string[],
  aliases: AliasTable,
  sets: readonly LoadedSet[],
  checks: Checks = {},
): WordResult[] {
  const drawableCache = new Map<string, ReturnType<typeof iconDrawing>>();
  const deniedIcons = new Set(checks.deny?.icons ?? []);
  const deniedWords = new Set(checks.deny?.words ?? []);
  return words.map((word) => {
    const quickdraw = resolveCategory(word, categories, aliases);
    const icons: WordResult["icons"] = {};
    for (const { config, set, index } of sets) {
      const match = findIcon(word, index);
      if (match === null) continue;
      const id = `${config.prefix}:${match.entry.icon}`;
      let drawing = drawableCache.get(id);
      if (drawing === undefined) {
        drawing = iconDrawing(set.json, match.entry.icon);
        drawableCache.set(id, drawing);
      }
      const excluded = checks.filter?.(config.prefix, match.entry.icon) ?? undefined;
      icons[config.prefix] = {
        name: match.name,
        icon: match.entry.icon,
        via: match.via,
        viaAlias: match.entry.viaAlias,
        drawable: drawing.ok,
        ...(drawing.ok ? { paint: drawing.paint } : { reason: drawing.reason }),
        ...(excluded === undefined ? {} : { excluded }),
        denied: deniedIcons.has(id),
      };
    }
    const wordDenied = deniedWords.has(normalizeWord(word));
    const chosen = wordDenied
      ? null
      : (sets.map((s) => s.config.prefix).find((prefix) => usable(icons[prefix])) ?? null);
    return { word, quickdraw, icons, wordDenied, chosen };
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
