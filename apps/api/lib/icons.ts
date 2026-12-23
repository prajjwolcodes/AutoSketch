// The icon data GET /api/v1/drawing serves (docs/specs/08-icon-source.md §4–5): the index, bundled
// at build time, so any route can resolve words without reading a file; and each bucket, read
// from public/data/icons/ on first use and then cached for the life of the server instance.
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  wordIcons,
  type BucketIcon,
  type IconBucket,
  type IconIndex,
  type IconSetAttribution,
  type IconSetInfo,
  type QDDrawing,
} from "@autosketch/shared";
import iconIndexJson from "../public/data/icons/index.json";

export const iconIndex: IconIndex = iconIndexJson;

const setsByPrefix = new Map(iconIndex.sets.map((set) => [set.prefix, set]));

/** public/data/icons/; next.config.ts's outputFileTracingIncludes ships it with the route. */
const ICONS_DIR = path.join(process.cwd(), "public", "data", "icons");

const cache = new Map<string, Promise<IconBucket>>();

/** The bucket holding `key` (`<key[0]>.json`), read once per server instance. */
function loadBucket(key: string): Promise<IconBucket> {
  const name = key[0];
  if (name === undefined || !/^[a-z0-9]$/.test(name)) {
    return Promise.reject(new Error(`Not an icon key: ${key}`));
  }
  let bucket = cache.get(name);
  if (bucket === undefined) {
    bucket = readFile(path.join(ICONS_DIR, `${name}.json`), "utf8").then(
      (text) => JSON.parse(text) as IconBucket,
    );
    // A failed read isn't cached, so the next request tries again.
    bucket.catch(() => cache.delete(name));
    cache.set(name, bucket);
  }
  return bucket;
}

export type IconDrawing = { drawing: QDDrawing; set: IconSetInfo };

/** An icon word's drawings, each with id `<set>:<icon>` and its set. */
export type WordIcons = {
  /** The one a turn starts with: the first icon of the word's first key. */
  first: IconDrawing;
  /**
   * The further ones, for "Draw another", in spec 03 §7's order. A function, since comparing the
   * drawings takes work that an answer with one drawing doesn't need.
   */
  others: () => IconDrawing[];
};

/** The icons of a word's served keys (`WordMatch.keys`). */
export async function loadIcons(keys: readonly string[]): Promise<WordIcons> {
  const lists = await Promise.all(
    keys.map(async (key) => {
      const icons = (await loadBucket(key)).icons[key];
      if (icons === undefined) throw new Error(`No icon for ${key}`);
      return icons;
    }),
  );
  const first = lists[0]?.[0];
  if (first === undefined) throw new Error("No keys");
  return {
    first: toIconDrawing(first),
    others: () => wordIcons(lists).slice(1).map(toIconDrawing),
  };
}

function toIconDrawing({ set: prefix, icon, strokes }: BucketIcon): IconDrawing {
  const id = `${prefix}:${icon}`;
  const set = setsByPrefix.get(prefix);
  if (set === undefined) throw new Error(`${id}: unknown set`);
  return { drawing: { id, strokes, width: 256, height: 256 }, set };
}

/** The response's `set` (spec 08 §5): who made the icon, and under which licence. */
export function setAttribution({
  prefix,
  name,
  author,
  licence,
  licenceUrl,
}: IconSetInfo): IconSetAttribution {
  return { prefix, name, author, licence, licenceUrl };
}
