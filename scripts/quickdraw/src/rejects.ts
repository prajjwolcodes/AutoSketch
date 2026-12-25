// review/rejected-doodles.json: the doodles that the user took out of the Quick, Draw! data, because they are rude
// (docs/specs/04-backend-api.md §2a). Written by the doodle review's "Export rejects" button; `build-data`
// leaves them out of the category files, so nothing can draw them, as an outline or in a rich scene. Only
// the user takes an entry off it.
import { readList, type ListKind, type ReviewList } from "@autosketch/icons/review-list";

export type Rejects = ReviewList<"doodles">;

export const REJECTS_FILE = new URL("../review/rejected-doodles.json", import.meta.url);

/** The list's entry for a doodle: "castle/6516894460805120". */
export const doodleKey = (category: string, id: string): string => `${category}/${id}`;

export const REJECTS: ListKind<"doodles"> = {
  name: "rejected doodles",
  keys: ["doodles"],
  clean: (_, entry) => {
    if (!/^[^/]*[^/\s]\/\d+$/.test(entry)) {
      throw new Error(`${JSON.stringify(entry)} is not like "castle/6516894460805120"`);
    }
    return entry;
  },
};

/** The rejected doodles' keys. A bad list stops the run. */
export async function readRejects(file: URL = REJECTS_FILE): Promise<ReadonlySet<string>> {
  return new Set((await readList(REJECTS, file)).doodles);
}

/**
 * Those of a category's doodles that aren't rejected. Nothing takes the place of a rejected one: it would
 * be a doodle that nobody has looked at. Throws if none is left, since a category can't be empty.
 */
export function withoutRejects<T extends { id: string }>(
  category: string,
  doodles: readonly T[],
  rejects: ReadonlySet<string>,
): T[] {
  const kept = doodles.filter(({ id }) => !rejects.has(doodleKey(category, id)));
  if (kept.length === 0 && doodles.length > 0) {
    throw new Error(
      "every doodle is rejected: to have the word draw nothing, reject it in the icon review instead",
    );
  }
  return kept;
}
