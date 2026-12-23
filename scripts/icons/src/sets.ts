// Icon sets: which ones, their licences, and each set's clean-name index
// (docs/specs/08-icon-source.md §1–2).
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** What we need from an Iconify set's `icons.json` (the IconifyJSON format). */
export type IconifyJson = {
  prefix: string;
  icons: Record<string, { body: string; width?: number; height?: number; hidden?: boolean }>;
  aliases?: Record<
    string,
    { parent: string; hidden?: boolean; rotate?: number; hFlip?: boolean; vFlip?: boolean }
  >;
  width?: number;
  height?: number;
};
/** `info.json`: the set's entry in Iconify's collection list. */
export type IconifyInfo = {
  name: string;
  total?: number;
  version?: string;
  author: { name: string; url?: string };
  license: { title: string; spdx?: string; url?: string };
  category?: string;
  palette?: boolean;
};
/** `metadata.json`: optional categories and style suffixes. */
export type IconifyMetadata = {
  categories?: Record<string, string[]>;
  suffixes?: Record<string, string>;
};
export type IconSet = { json: IconifyJson; info: IconifyInfo; metadata: IconifyMetadata };

export type SetConfig = {
  prefix: string;
  /**
   * Style suffixes to use, best first; "" is the plain name. Material Symbols' plain name is the
   * filled style, so its outline comes first.
   */
  styles: readonly string[];
  /** Style suffixes the set doesn't list in its metadata (Tabler's "-filled" variants). */
  extraStyleSuffixes?: readonly string[];
  /** Only the names on data/allow.json are used (src/allow.ts, spec 08 §2). */
  allowListOnly?: boolean;
  /** Who to credit, where the set's own `author` isn't the artists. */
  author?: string;
};

/**
 * The sets, in priority order (spec 08 §1): the first three approved 2026-12-22, the rest
 * 2026-12-23 (v1.2). New ones go last, so a name an earlier set has keeps its first picture.
 * Material Symbols was compared and left out; to compare it again, pass it with --extra (its
 * outline style needs `{ prefix: "material-symbols", styles: ["outline", ""] }`).
 */
export const SETS: readonly SetConfig[] = [
  { prefix: "tabler", styles: [""], extraStyleSuffixes: ["filled"] },
  { prefix: "lucide", styles: [""] },
  { prefix: "ph", styles: [""] },
  { prefix: "fluent-emoji-high-contrast", styles: [""] },
  // An interface set: about half of its icons for list words were pictures of the word.
  { prefix: "mdi", styles: [""], allowListOnly: true },
  // Iconify's author is the project; its licence asks for the artists (license.txt names 35).
  { prefix: "game-icons", styles: [""], author: "Lorc, Delapouite and contributors" },
];

/** SPDX ids we accept (spec 08 §1): permissive, and attribution at most. */
export const PERMISSIVE_LICENCES = new Set([
  "MIT",
  "ISC",
  "Apache-2.0",
  "CC-BY-3.0",
  "CC-BY-4.0",
  "CC0-1.0",
]);
/** Iconify collection categories that are logos only; never used. */
const BRAND_SET_CATEGORIES = new Set(["Logos"]);
/** Category names inside a set that hold brand marks: "Brands", "Logos", MDI's "Brand / Logo". */
const BRAND_CATEGORY = /^(brands?|logos?|brand \/ logo)$/i;

/** Why a set can't be used, or null if it can. Checked against the set's own metadata. */
export function refuseSet(info: IconifyInfo): string | null {
  const spdx = info.license.spdx;
  if (spdx === undefined || !PERMISSIVE_LICENCES.has(spdx)) {
    return `licence "${info.license.title}" (${spdx ?? "no SPDX id"}) is not on the allowlist`;
  }
  if (info.category !== undefined && BRAND_SET_CATEGORIES.has(info.category)) {
    return `category "${info.category}" is brand logos`;
  }
  if (info.palette === true) return "multicolour set";
  return null;
}

/** An icon chosen for a clean name: the icon's real name in the set, after aliases. */
export type IndexEntry = { icon: string; viaAlias: boolean };
export type CleanIndex = Map<string, IndexEntry>;

/**
 * Clean name → icon, for one set. A clean name is an icon's name without its style suffix; it is
 * kept only if one of the config's styles exists for it, isn't hidden (Iconify keeps deprecated
 * icons as hidden; Lucide's brand logos are among them), isn't a brand mark (a `brand-` prefix,
 * a `-logo` suffix, or a brand category in the set's metadata) and isn't a transformed alias.
 */
export function buildCleanIndex({ json, metadata }: IconSet, config: SetConfig): CleanIndex {
  const suffixes = [
    ...Object.keys(metadata.suffixes ?? {}).filter((s) => s !== ""),
    ...(config.extraStyleSuffixes ?? []),
  ].sort((a, b) => b.length - a.length); // "outline-rounded" before "rounded"
  const baseOf = (name: string): string => {
    for (const s of suffixes) if (name.endsWith(`-${s}`)) return name.slice(0, -s.length - 1);
    return name;
  };
  const brandIcons = new Set(
    Object.entries(metadata.categories ?? {})
      .filter(([category]) => BRAND_CATEGORY.test(category))
      .flatMap(([, names]) => names),
  );
  /** The icon a name stands for, following aliases; null if hidden or transformed on the way. */
  const resolve = (name: string, depth = 0): { icon: string; viaAlias: boolean } | null => {
    const icon = json.icons[name];
    if (icon !== undefined) return icon.hidden ? null : { icon: name, viaAlias: depth > 0 };
    const alias = json.aliases?.[name];
    if (alias === undefined || alias.hidden || depth > 8) return null;
    if (alias.rotate || alias.hFlip || alias.vFlip) return null;
    return resolve(alias.parent, depth + 1);
  };
  const names = [...Object.keys(json.icons), ...Object.keys(json.aliases ?? {})];
  const bases = new Set(names.map(baseOf));
  const index: CleanIndex = new Map();
  for (const base of [...bases].sort()) {
    if (base.startsWith("brand-") || base.endsWith("-logo")) continue;
    for (const style of config.styles) {
      const name = style === "" ? base : `${base}-${style}`;
      if (baseOf(name) !== base) continue;
      const found = resolve(name);
      if (found === null) continue;
      if (brandIcons.has(found.icon) || brandIcons.has(name) || brandIcons.has(base)) break;
      index.set(base, found);
      break;
    }
  }
  return index;
}

/**
 * Loads a set from its `@iconify-json/<prefix>` package, or from `<dir>/<prefix>/` when `dir` is
 * given (an unpacked package elsewhere, for comparing sets that aren't dependencies).
 */
export async function loadSet(prefix: string, dir?: string): Promise<IconSet> {
  const root =
    dir === undefined
      ? dirname(createRequire(import.meta.url).resolve(`@iconify-json/${prefix}/icons.json`))
      : join(dir, prefix);
  const read = async <T>(file: string, fallback?: T): Promise<T> => {
    try {
      return JSON.parse(await readFile(join(root, file), "utf8")) as T;
    } catch (error) {
      if (fallback !== undefined) return fallback;
      throw error;
    }
  };
  return {
    json: await read<IconifyJson>("icons.json"),
    info: await read<IconifyInfo>("info.json"),
    metadata: await read<IconifyMetadata>("metadata.json", {}),
  };
}

/** The viewBox size of an icon (its own, else the set's default, else 16 as Iconify assumes). */
export function iconSize(json: IconifyJson, name: string): { width: number; height: number } {
  const icon = json.icons[name];
  return {
    width: icon?.width ?? json.width ?? 16,
    height: icon?.height ?? json.height ?? 16,
  };
}
