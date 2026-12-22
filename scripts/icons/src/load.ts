// What both commands read: the icon sets, the deployed Quick, Draw! categories and aliases.
import { readFile } from "node:fs/promises";
import type { AliasTable, DataIndex } from "@autosketch/shared";
import type { LoadedSet } from "./coverage";
import { buildCleanIndex, loadSet, refuseSet, type SetConfig } from "./sets";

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
