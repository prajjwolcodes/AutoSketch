// build-data (docs/specs/08-icon-source.md §4): the served icon data, written to
// apps/api/public/data/icons/. One icon per key, from the first set in order whose icon converts,
// passes the automatic filter and isn't rejected by the review.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { IconBucket, IconIndex, IconSetInfo, Stroke } from "@autosketch/shared";
import type { LoadedSet } from "./coverage";
import type { DenyList } from "./deny";
import type { IconFilter, LetteringList } from "./filter";
import { iconDrawing } from "./icon-drawing";
import { refuseSet } from "./sets";
import { BOX_MAX, LIMITS } from "./to-drawing";

/** Where `build-data` writes: apps/api/public/data/icons/. */
export const ICONS_DIR = new URL("../../../apps/api/public/data/icons/", import.meta.url);

/** `IconIndex.version`: bump when the shape of the icon files changes. */
export const ICON_DATA_VERSION = 1;

/** A served key: a clean icon name, lowercase letters and digits joined by single hyphens. */
export const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type BuildInputs = {
  /** The shipped sets, in priority order. */
  sets: readonly LoadedSet[];
  /** Per set prefix, what the index says about it (`setInfo`), in the same order. */
  info: readonly IconSetInfo[];
  filter: IconFilter;
  lettering: LetteringList;
  deny: DenyList;
};

/** Per set, what happened to its clean names. */
export type SetCounts = {
  names: number;
  served: number;
  notDrawable: number;
  category: number;
  lettering: number;
  deniedIcon: number;
  /** Its icon was usable, but an earlier set's icon serves the key. */
  shadowed: number;
};

export type IconData = {
  sets: IconSetInfo[];
  keys: string[];
  deniedWords: string[];
  /** Bucket character → bucket, in bucket (sorted) order. */
  buckets: [string, IconBucket][];
  counts: Record<string, SetCounts>;
  /** Keys left out because their word is on the deny list's word list. */
  deniedKeys: string[];
};

/** The index entry for a loaded set: its own metadata, and the upstream version where it has none. */
export function setInfo(
  loaded: LoadedSet,
  { packageVersion, upstreamVersion }: { packageVersion: string; upstreamVersion?: string },
): IconSetInfo {
  const { info } = loaded.set;
  const prefix = loaded.config.prefix;
  const version = info.version ?? upstreamVersion;
  if (version === undefined) throw new Error(`${prefix}: no set version, here or upstream`);
  const licence = info.license.spdx;
  if (licence === undefined) throw new Error(`${prefix}: no SPDX licence id`);
  if (info.license.url === undefined) throw new Error(`${prefix}: no licence URL`);
  return {
    prefix,
    name: info.name,
    version,
    package: `@iconify-json/${prefix}@${packageVersion}`,
    author: info.author.name,
    licence,
    licenceUrl: info.license.url,
    attribution: `${info.name} by ${info.author.name}, ${licence}`,
  };
}

/**
 * Chooses each key's icon and converts it. Stops on anything that would make the data wrong
 * rather than smaller: a refused set, a deny or lettering entry naming an icon no shipped set
 * has (a typo would silently reject nothing), or a converted drawing outside the format.
 */
export function buildIconData({ sets, info, filter, lettering, deny }: BuildInputs): IconData {
  const prefixes = sets.map((s) => s.config.prefix);
  if (info.map((i) => i.prefix).join() !== prefixes.join()) {
    throw new Error(`set info is for ${info.map((i) => i.prefix).join(", ")}, not ${prefixes}`);
  }
  for (const { config, set } of sets) {
    const refused = refuseSet(set.info);
    if (refused !== null) throw new Error(`${config.prefix}: ${refused}`);
  }
  const has = (id: string): boolean => {
    const [prefix, icon] = id.split(":");
    const loaded = sets.find((s) => s.config.prefix === prefix);
    return loaded !== undefined && icon !== undefined && loaded.set.json.icons[icon] !== undefined;
  };
  for (const id of deny.icons) {
    if (!has(id)) throw new Error(`review/deny.json rejects ${id}, which no shipped set has`);
  }
  for (const id of Object.keys(lettering)) {
    if (!has(id)) throw new Error(`data/lettering.json lists ${id}, which no shipped set has`);
  }

  const deniedIcons = new Set(deny.icons);
  const deniedWords = [...new Set(deny.words)].sort();
  const deniedKeySet = new Set(deniedWords.map((w) => w.replace(/ /g, "-")));
  const counts: Record<string, SetCounts> = {};
  for (const prefix of prefixes) {
    counts[prefix] = {
      names: 0,
      served: 0,
      notDrawable: 0,
      category: 0,
      lettering: 0,
      deniedIcon: 0,
      shadowed: 0,
    };
  }

  const allKeys = [...new Set(sets.flatMap((s) => [...s.index.keys()]))].sort();
  const buckets = new Map<string, IconBucket>();
  const keys: string[] = [];
  const deniedKeys: string[] = [];
  const drawings = new Map<string, ReturnType<typeof iconDrawing>>();
  for (const key of allKeys) {
    if (!KEY.test(key)) throw new Error(`clean name ${JSON.stringify(key)} isn't a key`);
    if (deniedKeySet.has(key)) {
      deniedKeys.push(key);
      continue;
    }
    let chosen: { set: string; icon: string; strokes: Stroke[] } | null = null;
    for (const { config, set, index } of sets) {
      const entry = index.get(key);
      if (entry === undefined) continue;
      const tally = counts[config.prefix]!;
      tally.names++;
      const id = `${config.prefix}:${entry.icon}`;
      let drawing = drawings.get(id);
      if (drawing === undefined) {
        try {
          drawing = iconDrawing(set.json, entry.icon);
        } catch (error) {
          throw new Error(`${id}: ${error instanceof Error ? error.message : String(error)}`, {
            cause: error,
          });
        }
        drawings.set(id, drawing);
      }
      if (!drawing.ok) {
        tally.notDrawable++;
        continue;
      }
      const excluded = filter(config.prefix, entry.icon);
      if (excluded !== null) {
        tally[excluded.kind]++;
        continue;
      }
      if (deniedIcons.has(id)) {
        tally.deniedIcon++;
        continue;
      }
      if (chosen !== null) {
        tally.shadowed++;
        continue;
      }
      const problem = drawingProblem(drawing.strokes);
      if (problem !== null) throw new Error(`${id}: ${problem}`);
      chosen = { set: config.prefix, icon: entry.icon, strokes: drawing.strokes };
      tally.served++;
    }
    if (chosen === null) continue;
    keys.push(key);
    const c = key[0]!;
    let bucket = buckets.get(c);
    if (bucket === undefined) {
      bucket = { icons: {} };
      buckets.set(c, bucket);
    }
    bucket.icons[key] = chosen;
  }

  return {
    sets: info.map((i) => ({ ...i })),
    keys,
    deniedWords,
    buckets: [...buckets].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    counts,
    deniedKeys,
  };
}

/**
 * Why strokes aren't a drawing the API may serve, or null: the Quick, Draw! simplified format
 * (spec 03 §1) within the pipeline's limits (spec 08 §3). A last check on the converter's output.
 */
export function drawingProblem(strokes: readonly Stroke[]): string | null {
  if (strokes.length < LIMITS.minStrokes || strokes.length > LIMITS.maxStrokes) {
    return `${strokes.length} strokes, outside ${LIMITS.minStrokes}–${LIMITS.maxStrokes}`;
  }
  let points = 0;
  for (const [i, stroke] of strokes.entries()) {
    const [xs, ys] = stroke;
    if (xs.length === 0 || xs.length !== ys.length)
      return `stroke ${i} has ${xs.length}/${ys.length} x/y`;
    for (const v of [...xs, ...ys]) {
      if (!Number.isInteger(v) || v < 0 || v > BOX_MAX) return `stroke ${i} has coordinate ${v}`;
    }
    points += xs.length;
  }
  if (points < LIMITS.minPoints || points > LIMITS.maxPoints) {
    return `${points} points, outside ${LIMITS.minPoints}–${LIMITS.maxPoints}`;
  }
  return null;
}

/** The bytes written for a JSON file: compact, with a final newline (as the Quick, Draw! data). */
export function jsonText(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

/** `IconIndex.dataHash`: the bucket files' bytes in bucket order, then the denied words. */
export function iconDataHash(data: Pick<IconData, "buckets" | "deniedWords">): string {
  const hash = createHash("sha256");
  for (const [, bucket] of data.buckets) hash.update(jsonText(bucket));
  hash.update(data.deniedWords.map((w) => `${w}\n`).join(""));
  return hash.digest("hex").slice(0, 16);
}

export type IconWrite = {
  index: IconIndex;
  /** False when index.json already said the same (then `generatedAt` is the old one). */
  rewritten: boolean;
  files: { name: string; bytes: number }[];
  /** Old bucket files that no longer have keys, deleted. */
  removed: string[];
};

/**
 * Writes the buckets, deletes buckets that have no keys any more, then writes index.json last.
 * index.json is left as it is when everything but `generatedAt` is unchanged, so two builds of the
 * same inputs give the same bytes and `generatedAt` says when the data last changed. Other files
 * in the folder (NOTICE.txt) are left alone.
 */
export async function writeIconData(outDir: URL, data: IconData, now: Date): Promise<IconWrite> {
  await mkdir(outDir, { recursive: true });
  const files: IconWrite["files"] = [];
  for (const [c, bucket] of data.buckets) {
    const name = `${c}.json`;
    files.push({ name, bytes: await writeTextAtomic(new URL(name, outDir), jsonText(bucket)) });
  }
  const wanted = new Set(files.map((f) => f.name));
  const removed: string[] = [];
  for (const name of (await readdir(outDir)).sort()) {
    if (name === "index.json" || !name.endsWith(".json") || wanted.has(name)) continue;
    await rm(new URL(name, outDir));
    removed.push(name);
  }

  const file = new URL("index.json", outDir);
  const index: IconIndex = {
    version: ICON_DATA_VERSION,
    dataHash: iconDataHash(data),
    generatedAt: now.toISOString(),
    sets: data.sets,
    keys: data.keys,
    deniedWords: data.deniedWords,
  };
  const existing = await readExisting(file);
  if (existing !== null && sameExceptTime(existing, index)) {
    return { index: existing, rewritten: false, files, removed };
  }
  await writeTextAtomic(file, jsonText(index));
  return { index, rewritten: true, files, removed };
}

function sameExceptTime(a: IconIndex, b: IconIndex): boolean {
  return (
    typeof a.generatedAt === "string" &&
    jsonText({ ...a, generatedAt: "" }) === jsonText({ ...b, generatedAt: "" })
  );
}

async function readExisting(file: URL): Promise<IconIndex | null> {
  try {
    const value: unknown = JSON.parse(await readFile(file, "utf8"));
    return typeof value === "object" && value !== null ? (value as IconIndex) : null;
  } catch {
    return null;
  }
}

/** A temporary file, then a rename, so an interrupted build never leaves a half-written file. */
async function writeTextAtomic(file: URL, text: string): Promise<number> {
  const temp = new URL(`${file.href}.${process.pid}.tmp`);
  await writeFile(temp, text);
  await rename(temp, file);
  return Buffer.byteLength(text);
}
