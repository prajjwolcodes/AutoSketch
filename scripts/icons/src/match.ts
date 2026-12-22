// skribbl.io word → icon clean name (docs/specs/08-icon-source.md §2): the whole name must be the
// word, or its singular or plural. Nothing is stripped from the icon's name, so "car-crash" or
// "camera-off" never stand for "car" or "camera".
import { normalizeWord } from "@autosketch/shared";
import type { CleanIndex, IndexEntry } from "./sets";

export type IconVia = "exact" | "plural";
export type IconMatch = { name: string; via: IconVia; entry: IndexEntry };

/** The word as an icon name: normalized (spec 04 §3), spaces → hyphens. */
export function iconKey(word: string): string {
  return normalizeWord(word).replace(/ /g, "-");
}

/** The names tried, in order: the word; minus "s"; minus "es"; plus "s" (as spec 04 §3 rule 3). */
export function candidateNames(word: string): { name: string; via: IconVia }[] {
  const key = iconKey(word);
  if (key === "") return [];
  const forms: { name: string; via: IconVia }[] = [{ name: key, via: "exact" }];
  if (key.endsWith("s") && key.length > 1) forms.push({ name: key.slice(0, -1), via: "plural" });
  if (key.endsWith("es") && key.length > 2) forms.push({ name: key.slice(0, -2), via: "plural" });
  forms.push({ name: `${key}s`, via: "plural" });
  return forms;
}

/** The first candidate name the index has, or null. */
export function findIcon(word: string, index: CleanIndex): IconMatch | null {
  for (const { name, via } of candidateNames(word)) {
    const entry = index.get(name);
    if (entry !== undefined) return { name, via, entry };
  }
  return null;
}
