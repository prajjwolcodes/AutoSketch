// What the API ships (docs/specs/08-icon-source.md §4–5): the data files its word routes read,
// turned into `resolveWord`'s data by the same `wordDataFrom` (packages/shared) the API calls. The
// coverage report and the review page match words through this, so they show exactly what
// /api/v1/drawing and /api/v1/resolve answer, plural fall-through included (T8.12).
import { readdir, readFile } from "node:fs/promises";
import {
  wordDataFrom,
  type AliasFile,
  type BucketIcon,
  type CategoryData,
  type DataIndex,
  type IconBucket,
  type IconIndex,
  type Stroke,
  type WordData,
  type WordDataFiles,
} from "@autosketch/shared";
import { ICONS_DIR, type IconData } from "./build";

const API = new URL("../../../apps/api/", import.meta.url);

/** An icon a served key draws: its set and the icon's real name. */
export type ShippedIcon = { set: string; icon: string };

export type Shipped = {
  /** `resolveWord`'s data, from `wordDataFrom`. */
  data: WordData;
  /** A key's icons, from its bucket, first the one a turn starts with; empty if it isn't served. */
  iconsOf(key: string): readonly BucketIcon[];
  /** The icon index's `dataHash`; null for data built in memory (`shippedFromBuild`). */
  dataHash: string | null;
};

/** `Shipped` from the parsed files and the buckets' contents. */
export function shippedFrom(
  files: WordDataFiles,
  buckets: Iterable<IconBucket>,
  dataHash: string | null,
): Shipped {
  const icons = new Map<string, readonly BucketIcon[]>();
  for (const bucket of buckets) {
    for (const [key, list] of Object.entries(bucket.icons)) icons.set(key, list);
  }
  const iconsOf = (key: string) => icons.get(key) ?? [];
  const missing = files.icons.keys.filter((key) => iconsOf(key).length === 0);
  if (missing.length > 0) throw new Error(`no bucket serves ${missing.slice(0, 5).join(", ")}`);
  return { data: wordDataFrom(files), iconsOf, dataHash };
}

/** The data as `build-data` would write it, without writing it: for the "before the filter" row. */
export function shippedFromBuild(
  quickdraw: Pick<WordDataFiles, "index" | "aliases">,
  built: Pick<IconData, "keys" | "deniedWords" | "buckets">,
): Shipped {
  return shippedFrom(
    { ...quickdraw, icons: { keys: built.keys, deniedWords: built.deniedWords } },
    built.buckets.map(([, bucket]) => bucket),
    null,
  );
}

async function read<T>(url: URL): Promise<T> {
  return JSON.parse(await readFile(url, "utf8")) as T;
}

/** The API's files as committed: `apps/api/data/aliases.json` and `apps/api/public/data/`. */
export async function readShippedFiles(): Promise<{
  files: WordDataFiles;
  index: DataIndex;
  buckets: IconBucket[];
  iconIndex: IconIndex;
}> {
  const index = await read<DataIndex>(new URL("public/data/index.json", API));
  const aliases = await read<AliasFile>(new URL("data/aliases.json", API));
  const iconIndex = await read<IconIndex>(new URL("index.json", ICONS_DIR));
  const names = (await readdir(ICONS_DIR)).filter((name) => /^.\.json$/.test(name)).sort();
  const buckets = await Promise.all(
    names.map((name) => read<IconBucket>(new URL(name, ICONS_DIR))),
  );
  return { files: { index, aliases, icons: iconIndex }, index, buckets, iconIndex };
}

/** For each of these Quick, Draw! categories, its first `count` drawings. */
export async function readSamples(
  index: DataIndex,
  categories: Iterable<string>,
  count: number,
): Promise<Map<string, Stroke[][]>> {
  const slugs = new Map(index.categories.map(({ name, slug }) => [name, slug]));
  const entries = [...new Set(categories)].map(async (category): Promise<[string, Stroke[][]]> => {
    const slug = slugs.get(category);
    if (slug === undefined) throw new Error(`no Quick, Draw! category "${category}"`);
    const { drawings } = await read<CategoryData>(new URL(`public/data/${slug}.json`, API));
    return [category, drawings.slice(0, count).map((drawing) => drawing.strokes)];
  });
  return new Map(await Promise.all(entries));
}
