// review/deny.json: what the review by eye rejected (docs/specs/08-icon-source.md §8). Written by
// the review page's "Export rejects" button (review.ts) and honoured by every pipeline command.
import { normalizeWord } from "@autosketch/shared";
import {
  emptyList,
  formatList,
  listRevision,
  parseList,
  readList,
  writeList,
  type ListKind,
  type ReviewList,
} from "./review-list";

/**
 * - `words`: normalized words (spec 04 §3) that get no icon at all.
 * - `icons`: `<set>:<icon>` (the icon's real name, after Iconify aliases), never used for any word.
 */
export type DenyList = ReviewList<"words" | "icons">;

export const DENY_FILE = new URL("../review/deny.json", import.meta.url);

export const ICON_ID = /^[a-z0-9-]+:[a-z0-9-]+$/;

export const DENY: ListKind<"words" | "icons"> = {
  name: "deny list",
  keys: ["words", "icons"],
  clean: (key, entry) => {
    if (key === "icons") {
      if (!ICON_ID.test(entry)) throw new Error(`${JSON.stringify(entry)} is not <set>:<icon>`);
      return entry;
    }
    const word = normalizeWord(entry);
    if (word === "") throw new Error(`${JSON.stringify(entry)} is not a word`);
    return word;
  },
};

export const emptyDenyList = (): DenyList => emptyList(DENY);
export const parseDenyList = (value: unknown): DenyList => parseList(DENY, value);
export const formatDenyList = (list: DenyList): string => formatList(DENY, list);
export const denyRevision = (list: DenyList): string => listRevision(DENY, list);
/** The deny list, or an empty one if the file doesn't exist yet. */
export const readDenyList = (file: URL | string = DENY_FILE): Promise<DenyList> =>
  readList(DENY, file);
export const writeDenyList = (list: DenyList, file: URL | string = DENY_FILE): Promise<void> =>
  writeList(DENY, list, file);
