// Static data files the pipeline writes to apps/api/public/data/ (docs/specs/04-backend-api.md §2).
import type { Stroke } from "./drawing";

/** `<slug>.json`: one category's chosen drawings (§2 step 6). */
export type CategoryData = {
  /** Category name exactly as in categories.txt. */
  category: string;
  attribution: string;
  drawings: { id: string; strokes: Stroke[] }[];
};

/** `index.json`: every category that has a data file (§2 step 7). */
export type DataIndex = {
  /** Format version of these files; bumped when their shape changes. */
  version: number;
  /**
   * First 16 hex characters of the SHA-256 of the category files' bytes, concatenated in
   * `categories` order. Changes whenever any category's data changes.
   */
  dataHash: string;
  /** ISO 8601 time this index was last rewritten, i.e. when `version` or `dataHash` last changed. */
  generatedAt: string;
  /** In categories.txt order. */
  categories: { name: string; slug: string }[];
};

/** One icon set in the icon index (docs/specs/08-icon-source.md §4, §6). */
export type IconSetInfo = {
  /** Iconify prefix, the first part of a drawing id: "tabler". */
  prefix: string;
  name: string;
  /** The set's own version (upstream's when Iconify doesn't state it). */
  version: string;
  /** The Iconify package the icons come from: "@iconify-json/tabler@1.2.53". */
  package: string;
  author: string;
  /** SPDX id: "MIT". */
  licence: string;
  licenceUrl: string;
  /** "Tabler Icons by Paweł Kuna, MIT": the drawing response's `attribution`. */
  attribution: string;
  /** The artists of the served icons, most icons first, where the licence asks for each (CC BY). */
  authors?: IconAuthor[];
};

/** An artist of an icon set (spec 08 §6). */
export type IconAuthor = {
  name: string;
  url?: string;
  /** SPDX id, where it isn't the set's: "CC0-1.0". */
  licence?: string;
  /** How many different icons of theirs are served. */
  icons: number;
};

/** `icons/index.json`: every served icon key (spec 08 §4). */
export type IconIndex = {
  /** Format version of the icon files; bumped when their shape changes. */
  version: number;
  /**
   * First 16 hex characters of the SHA-256 of the bucket files' bytes, in bucket order, then
   * `deniedWords` one per line. Changes whenever what the icon data serves changes.
   */
  dataHash: string;
  /** ISO 8601 time this index was last rewritten, i.e. when anything but this field changed. */
  generatedAt: string;
  /** The shipped sets, in priority order. */
  sets: IconSetInfo[];
  /** Every served key, sorted by code unit. Key `k` is in bucket `<k[0]>.json`. */
  keys: string[];
  /** The words the review rejected, normalized and sorted: nothing draws them (spec 04 §3). */
  deniedWords: string[];
};

/** One icon under a key: `<set>:<icon>` is its drawing's id. */
export type BucketIcon = { set: string; icon: string; strokes: Stroke[] };

/**
 * `icons/<c>.json`: the served icons whose key starts with `c` (spec 08 §4). A key has every icon
 * that may be used for it, in set order *(v1.2, format version 2)*: a turn starts with the first,
 * and "Draw another" goes on with the rest. Never empty.
 */
export type IconBucket = { icons: Record<string, BucketIcon[]> };
