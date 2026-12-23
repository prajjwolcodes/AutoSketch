// The icon sets' credit in the popup's About (docs/specs/08-icon-source.md §6, spec 05 §2). A test
// checks this list against the served icon index's `sets`, so a set can't ship without its line.

/** The shipped icon sets, in the index's order, with their licences (SPDX ids). */
export const ICON_CREDITS = [
  { prefix: "tabler", name: "Tabler Icons", licence: "MIT" },
  { prefix: "lucide", name: "Lucide", licence: "ISC" },
  { prefix: "ph", name: "Phosphor", licence: "MIT" },
] as const;

/** Where the API serves the sets' licence texts (spec 08 §6). */
export const NOTICE_PATH = "/data/icons/NOTICE.txt";

/** "Icons: Tabler Icons (MIT), Lucide (ISC), Phosphor (MIT)." */
export function iconCreditText(): string {
  return `Icons: ${ICON_CREDITS.map((c) => `${c.name} (${c.licence})`).join(", ")}.`;
}
