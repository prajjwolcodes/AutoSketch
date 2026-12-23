// The extension's copy of the credits: the popup's About and the welcome page show them
// (docs/specs/08-icon-source.md §6). build-data writes it with the data, so the artists' counts
// are the data's; a test in apps/extension checks it against the icon index.
import type { IconSetInfo } from "@autosketch/shared";

export const CREDITS_FILE = new URL(
  "../../../apps/extension/src/popup/icon-credits.json",
  import.meta.url,
);

/** Each set's name and licence, in the index's order, and its artists where it has them. */
export function creditsText(sets: readonly IconSetInfo[]): string {
  const credits = sets.map(({ name, licence, authors }) => ({
    name,
    licence,
    // Their addresses are in NOTICE.txt.
    authors: authors?.map((author) => ({ ...author, url: undefined })),
  }));
  return `${JSON.stringify(credits, null, 2)}\n`;
}
