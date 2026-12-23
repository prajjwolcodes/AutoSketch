// data/allow.json: icon names picked by eye (docs/specs/08-icon-source.md §2). An allowed name
// passes the category rule, and a set marked `allowListOnly` has no other names at all. The
// lettering rules, the brand rule and review/deny.json still apply.
import { readFile } from "node:fs/promises";
import { ICON_ID } from "./deny";
import type { CleanIndex, SetConfig } from "./sets";

/** `<set>:<clean name>`, the name a word matches, not the icon behind an Iconify alias. */
export type AllowList = ReadonlySet<string>;

export const ALLOW_FILE = new URL("../data/allow.json", import.meta.url);

export async function readAllowList(file: URL | string = ALLOW_FILE): Promise<AllowList> {
  return parseAllowList(JSON.parse(await readFile(file, "utf8")));
}

/** Checks a parsed allow list: `{ version: 1, names }`, sorted and without duplicates. */
export function parseAllowList(value: unknown): AllowList {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("data/allow.json: expected an object");
  }
  const { version, names, ...rest } = value as Record<string, unknown>;
  if (version !== 1) throw new Error("data/allow.json: version must be 1");
  const extra = Object.keys(rest);
  if (extra.length > 0) throw new Error(`data/allow.json: unknown field ${extra.join(", ")}`);
  if (!Array.isArray(names)) throw new Error("data/allow.json: names must be a list");
  let previous = "";
  for (const name of names as unknown[]) {
    if (typeof name !== "string" || !ICON_ID.test(name)) {
      throw new Error(`data/allow.json: ${JSON.stringify(name)} is not <set>:<name>`);
    }
    if (name <= previous) {
      throw new Error(`data/allow.json: ${name} is out of order or twice (after ${previous})`);
    }
    previous = name;
  }
  return new Set(names as string[]);
}

/**
 * Each set's index as the allow list leaves it: an `allowListOnly` set keeps its allowed names, the
 * others keep all. Throws on a name its set doesn't have, so a typo can't silently allow nothing.
 */
export function applyAllowList<T extends { config: SetConfig; index: CleanIndex }>(
  sets: readonly T[],
  allow: AllowList,
): T[] {
  for (const id of allow) {
    const [prefix, name] = id.split(":") as [string, string];
    const set = sets.find((s) => s.config.prefix === prefix);
    if (set === undefined) throw new Error(`data/allow.json: ${id}: no shipped set ${prefix}`);
    if (!set.index.has(name)) throw new Error(`data/allow.json: ${id}: the set has no such name`);
  }
  return sets.map((set) => {
    if (set.config.allowListOnly !== true) return set;
    const kept = [...set.index].filter(([name]) => allow.has(`${set.config.prefix}:${name}`));
    return { ...set, index: new Map(kept) };
  });
}
