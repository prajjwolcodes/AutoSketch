// Who made each icon, for the sets whose licence asks for the author of each work: CC BY
// (docs/specs/08-icon-source.md §6). The answer is data/authors.json, which `pnpm --filter icons
// authors` makes from the set's own repository with `matchAuthors`; build-data only reads it.
import { readFile, writeFile } from "node:fs/promises";
import {
  drawingDistance,
  type IconAuthor,
  type IconSetInfo,
  type Stroke,
} from "@autosketch/shared";
import type { IconData } from "./build";
import { iconDrawing } from "./icon-drawing";
import type { IconifyJson } from "./sets";
import type { TarFile } from "./tar";

/** An artist. `licence`: SPDX id, where it isn't the set's. */
export type Artist = Omit<IconAuthor, "icons">;
export type SetAuthors = {
  /** The address the list was made from. */
  source: string;
  /** By key: the artist's folder in the repository. */
  artists: Record<string, Artist>;
  /** Icon name → its artist's key. */
  icons: Record<string, string>;
};
export type AuthorList = { version: 1; sets: Record<string, SetAuthors> };

export const AUTHORS_FILE = new URL("../data/authors.json", import.meta.url);

export async function readAuthorList(file: URL | string = AUTHORS_FILE): Promise<AuthorList> {
  return JSON.parse(await readFile(file, "utf8")) as AuthorList;
}

export async function writeAuthorList(
  list: AuthorList,
  file: URL | string = AUTHORS_FILE,
): Promise<void> {
  await writeFile(file, `${JSON.stringify(list, null, 2)}\n`);
}

/**
 * The data's sets, those under a CC BY licence with their artists: how many of each one's icons are in
 * the buckets, most first, then by name. Throws on an icon whose artist isn't known, so none can be
 * served without its credit.
 */
export function creditArtists(
  { sets, buckets }: Pick<IconData, "sets" | "buckets">,
  list: AuthorList,
): IconSetInfo[] {
  const served = buckets.flatMap(([, bucket]) => Object.values(bucket.icons).flat());
  return sets.map((set) => {
    if (!set.licence.startsWith("CC-BY-")) return set;
    const { artists = {}, icons = {} } = list.sets[set.prefix] ?? {};
    const counts = new Map<Artist, number>();
    for (const icon of new Set(served.filter((s) => s.set === set.prefix).map((s) => s.icon))) {
      const artist = artists[icons[icon] ?? ""];
      if (artist === undefined) {
        throw new Error(
          `${set.prefix}:${icon}: its licence asks for the author, and data/authors.json has none ` +
            "(pnpm --filter icons authors)",
        );
      }
      counts.set(artist, (counts.get(artist) ?? 0) + 1);
    }
    const authors = [...counts]
      .map(([artist, count]) => ({ ...artist, icons: count }))
      .sort((a, b) => b.icons - a.icons || (a.name < b.name ? -1 : 1));
    return { ...set, authors };
  });
}

/** Game Icons' repository, at the commit whose licence text NOTICE.txt holds (src/notice.ts). */
export const GAME_ICONS_COMMIT = "82d948812bfe3f269ef8f731dcdb07b08160edc4";
export const GAME_ICONS_ARCHIVE = `https://codeload.github.com/game-icons/icons/tar.gz/${GAME_ICONS_COMMIT}`;

/** Folders that license.txt doesn't name, or names otherwise. From game-icons.net's own pages. */
const OTHER_FOLDERS: Readonly<Record<string, Artist>> = {
  lucasms: { name: "Lucas" },
  "various-artists": {
    name: "Various artists",
    url: "https://commons.wikimedia.org",
    licence: "CC0-1.0",
  },
};

/** The artists in Game Icons' license.txt: "- Lorc, http://…", "- Zeromancer - CC0". */
export function parseArtists(licence: string): Artist[] {
  return [...licence.matchAll(/^- (.+?)(?:, (https?:\/\/\S+))?( - CC0)?\r?$/gm)].map(
    ([, name = "", url, cc0]) => ({
      name,
      ...(url === undefined ? {} : { url }),
      ...(cc0 === undefined ? {} : { licence: "CC0-1.0" }),
    }),
  );
}

/** Two tracings of one icon are closer than this (units of the 255 box); other icons are not. */
const SAME_DRAWING = 1;

/**
 * Who made each of a set's icons, from Game Icons' repository: `<artist>/<icon>.svg`, and the names
 * in license.txt. A name can be in two folders, so an icon's file is the one that traces to the
 * same drawing. Throws unless there is exactly one, and its folder's artist is known. Icons the
 * converter can't draw are left out: they are never served.
 */
export function matchAuthors(
  files: readonly TarFile[],
  json: IconifyJson,
): Omit<SetAuthors, "source"> {
  const licence = files.find(({ path }) => /^[^/]+\/license\.txt$/.test(path));
  if (licence === undefined) throw new Error("no license.txt in the repository");
  const byFolder = new Map(
    parseArtists(licence.data.toString("utf8")).map((artist) => [folderName(artist.name), artist]),
  );
  const candidates = new Map<string, { folder: string; svg: string }[]>();
  for (const { path, data } of files) {
    const [, folder, name] = /^[^/]+\/([^/]+)\/([^/]+)\.svg$/.exec(path) ?? [];
    if (folder === undefined || name === undefined) continue;
    const list = candidates.get(name) ?? [];
    candidates.set(name, [...list, { folder, svg: data.toString("utf8") }]);
  }

  const artists: Record<string, Artist> = {};
  const icons: Record<string, string> = {};
  for (const name of Object.keys(json.icons).sort()) {
    const ours = iconDrawing(json, name);
    if (!ours.ok || json.icons[name]?.hidden) continue;
    const same = (candidates.get(name) ?? []).filter(({ svg }) => {
      const theirs = traceSvg(svg);
      return theirs !== null && drawingDistance(ours.strokes, theirs) < SAME_DRAWING;
    });
    const folder = same[0]?.folder;
    if (folder === undefined || same.length > 1) {
      throw new Error(`${name}: ${same.length} files in the repository draw the same, expected 1`);
    }
    const artist = OTHER_FOLDERS[folder] ?? byFolder.get(folderName(folder));
    if (artist === undefined) throw new Error(`${name}: who is "${folder}"? Not in license.txt`);
    artists[folder] = artist;
    icons[name] = folder;
  }
  return {
    artists: Object.fromEntries(Object.entries(artists).sort(([a], [b]) => (a < b ? -1 : 1))),
    icons,
  };
}

/** "Andy Meneely" and `andymeneely`, "HeavenlyDog" and `heavenly-dog`: the same letters. */
function folderName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** A repository file as a drawing: white shapes on a black square, which Iconify leaves out. */
function traceSvg(svg: string): readonly Stroke[] | null {
  const [, width, height, inner = ""] =
    /<svg[^>]*viewBox="0 0 (\d+) (\d+)"[^>]*>([\s\S]*)<\/svg>/.exec(svg) ?? [];
  const body = inner.replace('<path d="M0 0h512v512H0z"/>', "");
  const icons = { icon: { body, width: Number(width), height: Number(height) } };
  const drawing = iconDrawing({ prefix: "repository", icons }, "icon");
  return drawing.ok ? drawing.strokes : null;
}
