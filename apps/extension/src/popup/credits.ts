// The icon sets' credit in the popup's About and on the welcome page (docs/specs/08-icon-source.md
// §6, spec 05 §2, §4). The icon pipeline writes icon-credits.json with the data; a test checks it
// against the served icon index's `sets`, so a set can't ship without its line, nor an artist
// without a name.
import credits from "./icon-credits.json";

export type IconCredit = {
  name: string;
  /** SPDX id. */
  licence: string;
  /** Its artists, most icons first, where the licence asks for each one's name (CC BY). */
  authors?: { name: string; icons: number; licence?: string }[];
};

/** The shipped icon sets, in the index's order. */
export const ICON_CREDITS: readonly IconCredit[] = credits;

/** Where the API serves the sets' licence texts (spec 08 §6). */
export const NOTICE_PATH = "/data/icons/NOTICE.txt";

/** "Icons: Tabler Icons (MIT), …, Game Icons by Delapouite, Lorc and 32 others (CC BY 3.0)." */
export function iconCreditText(sets = ICON_CREDITS): string {
  const lines = sets.map(
    ({ name, licence, authors }) => `${name}${byArtists(authors)} (${licenceName(licence)})`,
  );
  return `Icons: ${lines.join(", ")}.`;
}

/** " by Delapouite, Lorc and 32 others", or up to three names. */
function byArtists(authors: IconCredit["authors"] = []): string {
  const names = authors.map(({ name }) => name);
  if (names.length > 3) names.splice(2, names.length, `${names.length - 2} others`);
  const last = names.pop();
  if (last === undefined) return "";
  return ` by ${names.length === 0 ? last : `${names.join(", ")} and ${last}`}`;
}

/** Every artist to name, with how many of their icons are used: "Icons made by Lorc (1,387), …". */
export function iconArtists(sets = ICON_CREDITS): { count: number; text: string } {
  const artists = sets.flatMap(({ authors = [] }) => authors);
  const names = artists.map(({ name, icons, licence }) => {
    const terms = licence === undefined ? "" : `, ${licenceName(licence)}`;
    return `${name} (${icons.toLocaleString("en-US")}${terms})`;
  });
  return { count: artists.length, text: `Icons made by ${names.join(", ")}.` };
}

/** Creative Commons writes its licences' names with spaces: "CC BY 3.0", "CC0". */
function licenceName(spdx: string): string {
  return spdx.replace(/^CC-BY-/, "CC BY ").replace(/^CC0-1\.0$/, "CC0");
}
