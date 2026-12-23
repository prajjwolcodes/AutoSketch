// What the review page shows (docs/specs/08-icon-source.md §8), from a run's word results: each
// word's icons in the order the API's resolver falls through them (src/coverage.ts, T8.12), and
// *(v1.2)* what its alias gives it.
import {
  differenceOrder,
  drawingDistance,
  normalizeWord,
  rejectForms,
  resolveCategory,
  type Stroke,
} from "@autosketch/shared";
import { changeSince, type Answers } from "./answers";
import { iconCase, reviewable, shippedAnswer, type LoadedSet, type WordResult } from "./coverage";
import type { DenyList } from "./deny";
import { describeExclusion, SYMBOLIC_CATEGORIES, type Exclusion } from "./filter";
import { iconDrawing } from "./icon-drawing";
import type { ReviewCandidate, ReviewPage, ReviewWord } from "./preview";
import { cardTags } from "./review-tags";
import { iconSize } from "./sets";
import type { Shipped } from "./shipped";

export type ReviewMeta = {
  generatedAt: Date;
  notes: string[];
  /** The resolver's data: which words a Quick, Draw! alias draws. */
  data: Shipped["data"];
  /** The last release's answers, to mark what is new. */
  answers: Answers;
  /** For each Quick, Draw! category an alias maps to, a few of its drawings. */
  samples: ReadonlyMap<string, readonly (readonly Stroke[])[]>;
};

/**
 * The page's words, by name: every list word icons could draw, with its reviewable icons (drawable
 * and not dropped by the filter) in fall-through order, and the ones the filter dropped; and every
 * one a Quick, Draw! alias draws, with some of the category's drawings. Words left with nothing are
 * `dropped`. Rejects already in the deny list are shown as rejected by the page itself, not left
 * out.
 */
export function buildReview(
  results: readonly WordResult[],
  sets: readonly LoadedSet[],
  deny: DenyList,
  meta: ReviewMeta,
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
    // Another word can reach the same icon another way.
    return { ...found, via: option.via, name: option.name };
  };

  const words: ReviewWord[] = [];
  const dropped: ReviewWord[] = [];
  const droppedByCategory = new Map<string, Exclusion & { kind: "category" }>();
  for (const result of results) {
    const { word } = result;
    const aliased = aliasCategory(word, meta.data);
    if (!iconCase(result) && aliased === null) continue;
    const candidates = aliased === null ? result.options.filter(reviewable).map(card) : [];
    const distances = candidates.map((a, i) =>
      candidates.slice(0, i).map((b) => drawingDistance(a.strokes, b.strokes)),
    );
    const change = changeSince(meta.answers, word, shippedAnswer(result));
    const entry: ReviewWord = {
      word,
      key: normalizeWord(word),
      blockedBy: rejectForms(word),
      beats: aliased === null ? (result.quickdraw?.category ?? null) : null,
      ships: shippedAnswer(result),
      alias: aliased ?? candidates.find((c) => c.via === "alias")?.name ?? null,
      change:
        change === "new"
          ? "new"
          : change === "changed"
            ? "first"
            : change === "same" && pictures(candidates, distances, deny) > 1
              ? "more"
              : null,
      candidates,
      distances,
      samples: aliased === null ? [] : (meta.samples.get(aliased) ?? []),
      excluded: [],
    };
    for (const option of aliased === null ? result.options : []) {
      if (!option.drawable || option.excluded === undefined) continue;
      const shown = card(option);
      entry.excluded.push({ candidate: shown, reason: describeExclusion(option.excluded) });
      if (option.excluded.kind === "category") droppedByCategory.set(shown.id, option.excluded);
    }
    if (entry.candidates.length > 0 || aliased !== null) words.push(entry);
    else if (entry.excluded.length > 0) dropped.push(entry);
  }
  const byName = (a: ReviewWord, b: ReviewWord) => a.word.localeCompare(b.word, "en");
  words.sort(byName);
  dropped.sort(byName);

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
  const elsewhere = results.filter(
    (r) => r.quickdraw !== null && !r.wordDenied && !onPage.has(r.word),
  );
  return {
    generatedAt: meta.generatedAt,
    release: meta.answers.release,
    words,
    dropped,
    deny,
    coverage: { listSize: results.length, drawableElsewhere: elsewhere.length },
    sample: null,
    sources: {
      quickdraw: "Quick, Draw!",
      ...Object.fromEntries(sets.map(({ config, set }) => [config.prefix, set.info.name])),
    },
    notes: meta.notes,
    categoryTable,
  };
}

/**
 * The Quick, Draw! category an alias gives the word, rejected or not; null if none does. It is an
 * alias's when the word gets another category without the aliases, or none.
 */
function aliasCategory(word: string, { categories, aliases }: Shipped["data"]): string | null {
  const answer = resolveCategory(word, categories, aliases);
  const without = resolveCategory(word, categories, { ...aliases, aliases: {} });
  const same = answer?.via === without?.via && answer?.category === without?.category;
  return same ? null : (answer?.category ?? null);
}

/** How many pictures the word has with these rejects: the first, and "Draw another"'s. */
function pictures(
  candidates: readonly ReviewCandidate[],
  distances: readonly (readonly number[])[],
  deny: DenyList,
): number {
  const tags = cardTags(
    candidates.map((c) => ({ alias: c.via === "alias", rejected: deny.icons.includes(c.id) })),
    (i, j) => distances[Math.max(i, j)]?.[Math.min(i, j)] ?? 0,
    differenceOrder,
  );
  return tags.filter(({ tag }) => tag === "used" || tag === "another").length;
}
