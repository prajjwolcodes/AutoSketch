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
