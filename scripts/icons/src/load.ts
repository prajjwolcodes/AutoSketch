// What the commands read: the icon sets, the deployed Quick, Draw! categories and aliases, the sets'
// upstream metadata, the lettering list and the review's deny list.
import { readFile } from "node:fs/promises";
import type { AliasTable, DataIndex } from "@autosketch/shared";
import type { Checks, LoadedSet } from "./coverage";
import { readDenyList } from "./deny";
import { makeFilter, readLetteringList, type LetteringList } from "./filter";
import { buildCleanIndex, loadSet, refuseSet, type SetConfig } from "./sets";
import { readUpstream, type UpstreamMeta } from "./upstream";

const API = new URL("../../../apps/api/", import.meta.url);

export async function readQuickDraw(): Promise<{ categories: string[]; aliases: AliasTable }> {
  const index = JSON.parse(
    await readFile(new URL("public/data/index.json", API), "utf8"),
  ) as DataIndex;
  const aliases = JSON.parse(
    await readFile(new URL("data/aliases.json", API), "utf8"),
  ) as AliasTable;
  return { categories: index.categories.map((c) => c.name), aliases };
}

/** Loads and indexes each set; a set whose metadata fails `refuseSet` stops the run. */
export async function loadSets(configs: readonly SetConfig[], dir?: string): Promise<LoadedSet[]> {
  const loaded: LoadedSet[] = [];
  for (const config of configs) {
    const set = await loadSet(config.prefix, dir);
    const refused = refuseSet(set.info);
    if (refused !== null) throw new Error(`${config.prefix}: ${refused}`);
    loaded.push({ config, set, index: buildCleanIndex(set, config) });
  }
  return loaded;
}

/** `--extra=iconoir,hugeicons --extra-dir=<dir>`: more sets to compare, unpacked in `<dir>/<prefix>/`. */
export function parseExtra(extra: string | undefined): SetConfig[] {
  return (extra ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((prefix) => ({ prefix, styles: [""] }));
}

/** What the automatic filter and the review add to a run (spec 08 §2, §8). */
export type RunChecks = Checks & {
  upstream: Record<string, UpstreamMeta>;
  /** Per set, the icons its index uses that the upstream metadata doesn't list. */
  unlisted: Record<string, string[]>;
  lettering: LetteringList;
};

/**
 * Reads the upstream metadata, the lettering list and review/deny.json for the given (shipped)
 * sets. A set whose upstream version differs from the Iconify package's, or whose upstream
 * metadata misses more than 1% of the icons it would use, stops the run: the two are out of step.
 */
export async function loadChecks(sets: readonly LoadedSet[]): Promise<RunChecks> {
  const upstream = await readUpstream(sets.map((s) => s.config.prefix));
  const unlisted: Record<string, string[]> = {};
  for (const { config, set, index } of sets) {
    const meta = upstream[config.prefix];
    if (meta === undefined) continue;
    if (set.info.version !== undefined && meta.version !== set.info.version) {
      throw new Error(
        `${config.prefix}: Iconify has version ${set.info.version}, ${meta.source} is ${meta.version}`,
      );
    }
    const icons = [...new Set([...index.values()].map((e) => e.icon))];
    const missing = icons.filter((icon) => !meta.icons.has(icon)).sort();
    if (missing.length > icons.length / 100) {
      throw new Error(
        `${config.prefix}: ${meta.source} lacks ${missing.length} of ${icons.length} icons; is it the matching version?`,
      );
    }
    unlisted[config.prefix] = missing;
  }
  const lettering = await readLetteringList();
  const deny = await readDenyList();
  return { upstream, unlisted, lettering, deny, filter: makeFilter(upstream, lettering) };
}
