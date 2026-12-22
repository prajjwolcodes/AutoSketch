// What the review page shows (docs/specs/08-icon-source.md §8), from a run's word results.
import { normalizeWord } from "@autosketch/shared";
import type { LoadedSet, WordResult } from "./coverage";
import type { DenyList } from "./deny";
import { describeExclusion, SYMBOLIC_CATEGORIES, type Exclusion } from "./filter";
import { iconDrawing } from "./icon-drawing";
import type { ReviewCandidate, ReviewPage, ReviewWord } from "./preview";
import { iconSize } from "./sets";

/** The word goes to icons in the new resolution order: no Quick, Draw! rule 1–4 match. */
function iconCase(result: WordResult): boolean {
  return result.quickdraw === null || result.quickdraw.via === "partial";
}

/**
 * The page's words: every list word icons could draw, with its reviewable icons (drawable and not
 * dropped by the filter) and the ones the filter dropped. Words left with none are `dropped`.
 * Rejects already in the deny list are shown as rejected by the page itself, not left out.
 */
export function buildReview(
  results: readonly WordResult[],
  sets: readonly LoadedSet[],
  deny: DenyList,
  meta: { generatedAt: Date; notes: string[] },
): ReviewPage {
  const cards = new Map<string, ReviewCandidate>();
  const card = (loaded: LoadedSet, icon: string, via: ReviewCandidate["via"]): ReviewCandidate => {
    const id = `${loaded.config.prefix}:${icon}`;
    let found = cards.get(id);
    if (found === undefined) {
      const drawing = iconDrawing(loaded.set.json, icon);
      if (!drawing.ok) throw new Error(`${id} isn't drawable`);
      found = {
        id,
        setName: loaded.set.info.name,
        licence: loaded.set.info.license.title,
        body: loaded.set.json.icons[icon]?.body ?? "",
        viewBox: iconSize(loaded.set.json, icon),
        strokes: drawing.strokes,
        points: drawing.points,
        paint: drawing.paint,
        via,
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
      candidates: [],
      excluded: [],
    };
    for (const loaded of sets) {
      const candidate = result.icons[loaded.config.prefix];
      if (candidate === undefined || !candidate.drawable) continue;
      const shown = card(loaded, candidate.icon, candidate.via);
      if (candidate.excluded === undefined) {
        entry.candidates.push(shown);
      } else {
        entry.excluded.push({ candidate: shown, reason: describeExclusion(candidate.excluded) });
        if (candidate.excluded.kind === "category")
          droppedByCategory.set(shown.id, candidate.excluded);
      }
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
