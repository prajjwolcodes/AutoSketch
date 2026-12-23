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
  /** Normalized words that get no icon, whatever key they would reach (spec 08 §2). Sorted. */
  deniedWords: string[];
};

/** `icons/<c>.json`: the served icons whose key starts with `c` (spec 08 §4). */
export type IconBucket = {
  icons: Record<string, { set: string; icon: string; strokes: Stroke[] }>;
};
