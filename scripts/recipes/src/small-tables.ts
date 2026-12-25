// A small set of good tables for the tests, to change one thing at a time, and a small library.
import type { LibraryDrawing } from "@autosketch/shared";
import type { Library } from "./library";
import { NO_CATEGORY, type Tables } from "./tables";

export const small = (): Tables => ({
  templates: [
    {
      name: "farm",
      about: "farm animals",
      backgrounds: ["Skyblue", "Mint"],
      ground: "grass",
      props: [{ word: "barn", slot: "ground-left", scale: 1 }],
      examples: ["pig"],
    },
  ],
  drawings: { farm: { "quickdraw:pig": ["Pink"] }, [NO_CATEGORY]: {} },
  words: { farm: ["cow", "pig"], [NO_CATEGORY]: ["zigzag"] },
  colours: { cow: "none", pig: ["Pink"] },
  rejects: { version: 1, colours: [], scenes: [] },
});

/** A picture frame: the area inside it and the frame itself are closed, the inside is the larger one. */
const frame = (id: string): LibraryDrawing => ({
  id,
  strokes: [
    [
      [0, 200, 200, 0, 0],
      [0, 0, 200, 200, 0],
    ],
    [
      [30, 170, 170, 30, 30],
      [30, 30, 170, 170, 30],
    ],
  ],
});

/**
 * Words with the ids of their drawings, each a frame: icons (`["tabler:pig"]`), or the doodles of a
 * Quick, Draw! category (`{ pig: ["1", "2"] }`). `borrowers` are those whose pictures are another word's.
 */
export function smallLibrary(
  words: Record<string, readonly string[] | Record<string, readonly string[]>>,
  borrowers: readonly string[] = [],
): Library {
  const known = new Map(
    Object.entries(words).map(([word, from]) => {
      const isIcons = Array.isArray(from);
      const [[quickdraw, ids] = ["", []]] = isIcons ? [["", from]] : Object.entries(from);
      const drawings = (ids as readonly string[]).map(frame);
      return [word, { drawings, quickdraw: isIcons ? null : quickdraw }] as const;
    }),
  );
  return {
    drawingsOf: (word) => known.get(word)?.drawings ?? [],
    isLibraryWord: (word) => (known.get(word)?.drawings.length ?? 0) > 0,
    quickdrawOf: (word) => known.get(word)?.quickdraw ?? null,
    borrows: (word) => borrowers.includes(word),
  };
}
