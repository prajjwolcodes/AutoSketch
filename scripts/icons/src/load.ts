// What the commands read: the icon sets, the sets' upstream metadata, the allow and lettering lists
// and the review's deny list. The API's own data (categories, aliases, icon index) is
// src/shipped.ts's.
import { applyAllowList, readAllowList, type AllowList } from "./allow";
import type { Checks, LoadedSet } from "./coverage";
import { readDenyList, type DenyList } from "./deny";
import { makeFilter, readLetteringList, type LetteringList } from "./filter";
import type { IconFilter } from "./filter";
import { buildCleanIndex, loadSet, refuseSet, SETS, type SetConfig } from "./sets";
import { readUpstream, type UpstreamMeta } from "./upstream";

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

/** The shipped sets, with the names the allow list leaves them, and their checks. */
export async function loadShippedSets(): Promise<{ sets: LoadedSet[]; checks: RunChecks }> {
  const allow = await readAllowList();
  const sets = applyAllowList(await loadSets(SETS), allow);
  return { sets, checks: await loadChecks(sets, allow) };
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
  filter: IconFilter;
  deny: DenyList;
  allow: AllowList;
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
export async function loadChecks(sets: readonly LoadedSet[], allow: AllowList): Promise<RunChecks> {
  const upstream = await readUpstream(
    sets.map(({ config, set }) => ({ prefix: config.prefix, metadata: set.metadata })),
  );
  const unlisted: Record<string, string[]> = {};
  for (const { config, set, index } of sets) {
    const meta = upstream[config.prefix];
    if (meta === undefined) continue;
    const expected = set.info.version;
    if (expected !== undefined && meta.version !== undefined && meta.version !== expected) {
      throw new Error(
        `${config.prefix}: Iconify has version ${expected}, ${meta.source} is ${meta.version}`,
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
  const filter = makeFilter(upstream, lettering, allow);
  return { upstream, unlisted, lettering, deny, allow, filter };
}
