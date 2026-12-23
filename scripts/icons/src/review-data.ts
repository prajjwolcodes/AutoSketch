// What the review page shows (docs/specs/08-icon-source.md §8), from a run's word results: each
// word's icons in the order the API's resolver falls through them (src/coverage.ts, T8.12).
import { normalizeWord } from "@autosketch/shared";
import { fallThrough, iconCase, type LoadedSet, type WordResult } from "./coverage";
import type { DenyList } from "./deny";
import { describeExclusion, SYMBOLIC_CATEGORIES, type Exclusion } from "./filter";
import { iconDrawing } from "./icon-drawing";
import type { ReviewCandidate, ReviewPage, ReviewWord } from "./preview";
import { iconSize } from "./sets";

/**
 * The page's words: every list word icons could draw, with its reviewable icons (drawable and not
 * dropped by the filter) in fall-through order, and the ones the filter dropped. Words left with
 * none are `dropped`. Rejects already in the deny list are shown as rejected by the page itself,
 * not left out.
 */
export function buildReview(
  results: readonly WordResult[],
  sets: readonly LoadedSet[],
  deny: DenyList,
  meta: { generatedAt: Date; notes: string[] },
): ReviewPage {
  const cards = new Map<string, ReviewCandidate>();
  const card = (option: {
    set: string;
    icon: string;
    via: ReviewCandidate["via"];
    name: string;
  }): ReviewCandidate => {
    const id = `${option.set}:${option.icon}`;
    let found = cards.get(id);
    if (found === undefined) {
      const loaded = sets.find((s) => s.config.prefix === option.set);
      if (loaded === undefined) throw new Error(`${id}: no loaded set ${option.set}`);
      const drawing = iconDrawing(loaded.set.json, option.icon);
      if (!drawing.ok) throw new Error(`${id} isn't drawable`);
      found = {
        id,
        setName: loaded.set.info.name,
        licence: loaded.set.info.license.title,
        body: loaded.set.json.icons[option.icon]?.body ?? "",
        viewBox: iconSize(loaded.set.json, option.icon),
        strokes: drawing.strokes,
        points: drawing.points,
        paint: drawing.paint,
        via: option.via,
        name: option.name,
      };
      cards.set(id, found);
    }
    return found;
  };

  const words: ReviewWord[] = [];
  const dropped: ReviewWord[] = [];
  const droppedByCategory = new Map<string, Exclusion & { kind: "category" }>();
  for (const result of results) {
    if (!iconCase(result)) continue;
    const entry: ReviewWord = {
      word: result.word,
      key: normalizeWord(result.word),
      beats: result.quickdraw?.via === "partial" ? result.quickdraw.category : null,
      ships: result.served === null ? null : `${result.served.set}:${result.served.icon}`,
      candidates: fallThrough(result, deny).map(card),
      excluded: [],
    };
    for (const option of result.options) {
      if (!option.drawable || option.excluded === undefined) continue;
      const shown = card(option);
      entry.excluded.push({ candidate: shown, reason: describeExclusion(option.excluded) });
      if (option.excluded.kind === "category") droppedByCategory.set(shown.id, option.excluded);
    }
    if (entry.candidates.length > 0) words.push(entry);
    else if (entry.excluded.length > 0) dropped.push(entry);
  }

  const categoryTable = sets.map(({ config }) => ({
    prefix: config.prefix,
    categories: (SYMBOLIC_CATEGORIES[config.prefix] ?? []).map((name) => ({
      name,
      count: [...droppedByCategory].filter(
        ([id, e]) => id.startsWith(`${config.prefix}:`) && e.categories.includes(name),
      ).length,
    })),
  }));

  const onPage = new Set(words.map((w) => w.word));
  return {
    generatedAt: meta.generatedAt,
    words,
    dropped,
    deny,
    coverage: {
      listSize: results.length,
      drawableElsewhere: results.filter((r) => r.quickdraw !== null && !onPage.has(r.word)).length,
    },
    notes: meta.notes,
    categoryTable,
  };
}
