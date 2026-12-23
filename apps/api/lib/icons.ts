// The icon data GET /api/v1/drawing serves (docs/specs/08-icon-source.md §4–5): the index, bundled
// at build time, so any route can resolve words without reading a file; and each bucket, read
// from public/data/icons/ on first use and then cached for the life of the server instance.
import { readFile } from "node:fs/promises";
import path from "node:path";
import type {
  IconBucket,
  IconIndex,
  IconKeys,
  IconSetAttribution,
  IconSetInfo,
  QDDrawing,
} from "@autosketch/shared";
import iconIndexJson from "../public/data/icons/index.json";

export const iconIndex: IconIndex = iconIndexJson;

export const iconKeys: IconKeys = {
  keys: new Set(iconIndex.keys),
  deniedWords: new Set(iconIndex.deniedWords),
};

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

/** A served key's drawing, id `<set>:<icon>`, and its set. */
export async function loadIcon(key: string): Promise<IconDrawing> {
  const entry = (await loadBucket(key)).icons[key];
  if (entry === undefined) throw new Error(`No icon for ${key}`);
  const set = setsByPrefix.get(entry.set);
  if (set === undefined) throw new Error(`${key}: unknown set ${entry.set}`);
  return {
    drawing: { id: `${entry.set}:${entry.icon}`, strokes: entry.strokes, width: 256, height: 256 },
    set,
  };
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
