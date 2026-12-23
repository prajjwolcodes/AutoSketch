// Each icon set's own metadata: the categories (and tags) its project gives each icon
// (docs/specs/08-icon-source.md §2). Iconify's packages carry none for the first three sets, so
// they come from upstream, at the version that matches the Iconify package:
// - Tabler: `@tabler/icons` (dev dependency), `icons.json`: one category per icon;
// - Phosphor: `@phosphor-icons/core` (dev dependency), its `icons` catalog: several per icon;
// - Lucide: no npm package has them; `icons/<name>.json` in the GitHub repository, at the commit
//   of the matching release, downloaded once and cached in out/ (checked against a SHA-256).
// Fluent Emoji has them in the Iconify package itself. Material Design Icons are picked one by one
// (data/allow.json), and Game Icons has none.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { IconifyMetadata } from "./sets";
import { readTarGz } from "./tar";

export type IconMeta = { categories: string[]; tags: string[] };
export type UpstreamMeta = {
  /** What it was read from, for the report. */
  source: string;
  /** The upstream version, when the source states it. */
  version?: string;
  icons: Map<string, IconMeta>;
};

const require = createRequire(import.meta.url);

/**
 * Lucide 1.94.0 (2026-12-17) is the release `@iconify-json/lucide@1.2.168` was built from: the
 * Iconify package was published the next day, and the two have exactly the same 2,199 icon names.
 */
export const LUCIDE_SOURCE = {
  release: "1.94.0",
  commit: "4efd7845f98665cbc764c055fa90f3ac526ffc90",
  url: "https://codeload.github.com/lucide-icons/lucide/tar.gz/4efd7845f98665cbc764c055fa90f3ac526ffc90",
  /** SHA-256 of `lucideMetadataText` of the archive's `icons/*.json`, not of the archive bytes. */
  sha256: "83ea8540e33c2eac8c21a71bd84e4d42cf9ad1ae410af90ee10182cddcbb938c",
} as const;

const CACHE_DIR = new URL("../out/upstream/", import.meta.url);

export function readTablerMeta(): UpstreamMeta {
  const version = packageVersion("@tabler/icons");
  const json = require("@tabler/icons/icons.json") as Record<
    string,
    { category?: string; tags?: (string | number)[] }
  >;
  const icons = new Map<string, IconMeta>();
  for (const [name, icon] of Object.entries(json)) {
    icons.set(name, {
      categories: icon.category === undefined || icon.category === "" ? [] : [icon.category],
      tags: (icon.tags ?? []).map(String),
    });
  }
  return { source: `@tabler/icons@${version} icons.json`, version, icons };
}

export async function readPhosphorMeta(): Promise<UpstreamMeta> {
  const version = packageVersion("@phosphor-icons/core");
  const { icons: catalog } = await import("@phosphor-icons/core");
  const icons = new Map<string, IconMeta>();
  for (const icon of catalog) {
    icons.set(icon.name, { categories: [...icon.categories], tags: [...icon.tags] });
  }
  return { source: `@phosphor-icons/core@${version}`, version, icons };
}

/** Lucide's per-icon metadata files, name → file text, from the cache or the pinned archive. */
export async function readLucideMeta(fetchImpl: typeof fetch = fetch): Promise<UpstreamMeta> {
  const cache = new URL(`lucide-${LUCIDE_SOURCE.commit}.json`, CACHE_DIR);
  let files: Record<string, string> | undefined;
  try {
    const cached = JSON.parse(await readFile(cache, "utf8")) as Record<string, string>;
    if (sha256(lucideMetadataText(cached)) === LUCIDE_SOURCE.sha256) files = cached;
  } catch {
    // not cached yet, or unreadable: download again
  }
  if (files === undefined) {
    const response = await fetchImpl(LUCIDE_SOURCE.url);
    if (!response.ok)
      throw new Error(`Lucide metadata: HTTP ${response.status} from ${LUCIDE_SOURCE.url}`);
    files = lucideIconFiles(Buffer.from(await response.arrayBuffer()));
    const hash = sha256(lucideMetadataText(files));
    if (hash !== LUCIDE_SOURCE.sha256) {
      throw new Error(`Lucide metadata: SHA-256 ${hash} is not the pinned ${LUCIDE_SOURCE.sha256}`);
    }
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(cache, JSON.stringify(files));
  }
  return parseLucideMeta(files);
}

/** `<root>/icons/<name>.json` of a GitHub source tarball, name → text. */
export function lucideIconFiles(archive: Buffer): Record<string, string> {
  const files: Record<string, string> = {};
  for (const { path, data } of readTarGz(archive)) {
    const match = /^[^/]+\/icons\/([^/]+)\.json$/.exec(path);
    if (match?.[1] !== undefined) files[match[1]] = data.toString("utf8");
  }
  return files;
}

/** What the pinned hash covers: each file's name and text, in name order. */
export function lucideMetadataText(files: Record<string, string>): string {
  return Object.keys(files)
    .sort()
    .map((name) => `${name}\n${files[name]}\n`)
    .join("");
}

export function parseLucideMeta(files: Record<string, string>): UpstreamMeta {
  const icons = new Map<string, IconMeta>();
  for (const [name, text] of Object.entries(files)) {
    const json = JSON.parse(text) as { categories?: string[]; tags?: string[] };
    icons.set(name, { categories: json.categories ?? [], tags: json.tags ?? [] });
  }
  return {
    source: `lucide ${LUCIDE_SOURCE.release} (commit ${LUCIDE_SOURCE.commit.slice(0, 7)}) icons/*.json`,
    version: LUCIDE_SOURCE.release,
    icons,
  };
}

/** The categories in the Iconify package's own metadata.json, which maps each to its icons. */
export function readIconifyMeta(prefix: string, metadata: IconifyMetadata): UpstreamMeta {
  const icons = new Map<string, IconMeta>();
  for (const [category, names] of Object.entries(metadata.categories ?? {})) {
    for (const name of names) {
      const icon = icons.get(name);
      if (icon === undefined) icons.set(name, { categories: [category], tags: [] });
      else icon.categories.push(category);
    }
  }
  const name = `@iconify-json/${prefix}`;
  return { source: `${name}@${packageVersion(name)} metadata.json`, icons };
}

/** The metadata of each set that has any. A set not known here stops the run. */
export async function readUpstream(
  sets: readonly { prefix: string; metadata: IconifyMetadata }[],
): Promise<Record<string, UpstreamMeta>> {
  type Reader = (
    prefix: string,
    metadata: IconifyMetadata,
  ) => UpstreamMeta | Promise<UpstreamMeta> | null;
  const readers: Record<string, Reader> = {
    tabler: readTablerMeta,
    lucide: () => readLucideMeta(),
    ph: readPhosphorMeta,
    "fluent-emoji-high-contrast": readIconifyMeta,
    mdi: () => null, // picked one by one; Iconify's metadata.json lists only some of its icons
    "game-icons": () => null, // no categories, in Iconify or upstream
  };
  const result: Record<string, UpstreamMeta> = {};
  for (const { prefix, metadata } of sets) {
    const reader = readers[prefix];
    if (reader === undefined) throw new Error(`${prefix}: no upstream metadata reader`);
    const meta = await reader(prefix, metadata);
    if (meta !== null) result[prefix] = meta;
  }
  return result;
}

/**
 * An installed package's version. Read from its package.json next to its entry point, since
 * `@phosphor-icons/core` doesn't export `./package.json`.
 */
export function packageVersion(name: string): string {
  return installedPackage(name).version;
}

/** An installed package's folder and version, found by walking up from its entry point. */
export function installedPackage(name: string): { dir: string; version: string } {
  let dir = dirname(require.resolve(name));
  for (;;) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        name?: string;
        version?: string;
      };
      if (pkg.name === name && pkg.version !== undefined) return { dir, version: pkg.version };
    } catch {
      // no package.json here; keep going up
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`${name}: package.json not found`);
    dir = parent;
  }
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
