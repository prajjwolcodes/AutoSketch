// How many words of the skribbl.io list AutoSketch can draw: today (Quick, Draw! with aliases),
// and with icons (docs/reports/coverage-m8.md, docs/specs/08-icon-source.md).
import { resolveCategory, type AliasTable, type MatchVia } from "@autosketch/shared";
import { iconDrawing } from "./icon-drawing";
import { findIcon, type IconVia } from "./match";
import type { CleanIndex, IconSet, SetConfig } from "./sets";

export type LoadedSet = { config: SetConfig; set: IconSet; index: CleanIndex };

export type WordResult = {
  word: string;
  /** Today's resolution (spec 04 §3), or null. */
  quickdraw: { category: string; via: MatchVia } | null;
  /** Per set prefix: the matched clean name, and whether its icon makes a drawing within limits. */
  icons: Record<
    string,
    {
      name: string;
      icon: string;
      via: IconVia;
      viaAlias: boolean;
      drawable: boolean;
      reason?: string;
      paint?: string;
    }
  >;
};

export function analyzeWords(
  words: readonly string[],
  categories: readonly string[],
  aliases: AliasTable,
  sets: readonly LoadedSet[],
): WordResult[] {
  const drawableCache = new Map<string, ReturnType<typeof iconDrawing>>();
  return words.map((word) => {
    const quickdraw = resolveCategory(word, categories, aliases);
    const icons: WordResult["icons"] = {};
    for (const { config, set, index } of sets) {
      const match = findIcon(word, index);
      if (match === null) continue;
      const key = `${config.prefix}:${match.entry.icon}`;
      let drawing = drawableCache.get(key);
      if (drawing === undefined) {
        drawing = iconDrawing(set.json, match.entry.icon);
        drawableCache.set(key, drawing);
      }
      icons[config.prefix] = {
        name: match.name,
        icon: match.entry.icon,
        via: match.via,
        viaAlias: match.entry.viaAlias,
        drawable: drawing.ok,
        ...(drawing.ok ? { paint: drawing.paint } : { reason: drawing.reason }),
      };
    }
    return { word, quickdraw, icons };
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
