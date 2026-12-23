// skribbl.io word → icon clean name (docs/specs/08-icon-source.md §2): the whole name must be the
// word, or its singular or plural. Nothing is stripped from the icon's name, so "car-crash" or
// "camera-off" never stand for "car" or "camera". The key and its forms come from
// `packages/shared` (`iconKey`, `iconKeyForms`), which the API's `resolveWord` uses too (T8.9).
import { iconKey, iconKeyForms, type IconKeyForm } from "@autosketch/shared";
import type { CleanIndex, IndexEntry } from "./sets";

export { iconKey };

export type IconVia = IconKeyForm["via"];
export type IconMatch = { name: string; via: IconVia; entry: IndexEntry };

/** The names tried, in order: the word; minus "s"; minus "es"; plus "s" (as spec 04 §3 rule 3). */
export function candidateNames(word: string): { name: string; via: IconVia }[] {
  return iconKeyForms(word).map(({ key, via }) => ({ name: key, via }));
}

/** The first candidate name the index has, or null. */
export function findIcon(word: string, index: CleanIndex): IconMatch | null {
  for (const { name, via } of candidateNames(word)) {
    const entry = index.get(name);
    if (entry !== undefined) return { name, via, entry };
  }
  return null;
}
