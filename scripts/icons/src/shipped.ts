// What the API ships (docs/specs/08-icon-source.md §4–5): the data files its word routes read,
// turned into `resolveWord`'s data by the same `wordDataFrom` (packages/shared) the API calls. The
// coverage report and the review page match words through this, so they show exactly what
// /api/v1/drawing and /api/v1/resolve answer, plural fall-through included (T8.12).
import { readdir, readFile } from "node:fs/promises";
import {
  wordDataFrom,
  type AliasTable,
  type DataIndex,
  type IconBucket,
  type IconIndex,
  type WordData,
  type WordDataFiles,
} from "@autosketch/shared";
import { ICONS_DIR, type IconData } from "./build";

const API = new URL("../../../apps/api/", import.meta.url);

/** The icon a served key draws: its set and the icon's real name. */
export type ShippedIcon = { set: string; icon: string };

export type Shipped = {
  /** `resolveWord`'s data, from `wordDataFrom`. */
  data: WordData;
  /** The icon served for a key, from its bucket; undefined for a key that isn't served. */
  iconOf(key: string): ShippedIcon | undefined;
  /** The icon index's `dataHash`; null for data built in memory (`shippedFromBuild`). */
  dataHash: string | null;
};

/** `Shipped` from the parsed files and the buckets' contents. */
export function shippedFrom(
  files: WordDataFiles,
  buckets: Iterable<IconBucket>,
  dataHash: string | null,
): Shipped {
  const icons = new Map<string, ShippedIcon>();
  for (const bucket of buckets) {
    for (const [key, { set, icon }] of Object.entries(bucket.icons)) icons.set(key, { set, icon });
  }
  const missing = files.icons.keys.filter((key) => !icons.has(key));
  if (missing.length > 0) throw new Error(`no bucket serves ${missing.slice(0, 5).join(", ")}`);
  return { data: wordDataFrom(files), iconOf: (key) => icons.get(key), dataHash };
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

/** The API's files as committed: `apps/api/data/aliases.json` and `apps/api/public/data/`. */
export async function readShippedFiles(): Promise<{
  files: WordDataFiles;
  buckets: IconBucket[];
  iconIndex: IconIndex;
}> {
  const read = async <T>(url: URL): Promise<T> => JSON.parse(await readFile(url, "utf8")) as T;
  const index = await read<DataIndex>(new URL("public/data/index.json", API));
  const aliases = await read<AliasTable>(new URL("data/aliases.json", API));
  const iconIndex = await read<IconIndex>(new URL("index.json", ICONS_DIR));
  const names = (await readdir(ICONS_DIR)).filter((name) => /^.\.json$/.test(name)).sort();
  const buckets = await Promise.all(
    names.map((name) => read<IconBucket>(new URL(name, ICONS_DIR))),
  );
  return { files: { index, aliases, icons: iconIndex }, buckets, iconIndex };
}
