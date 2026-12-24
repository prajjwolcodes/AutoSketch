// review/rejects.json: what the user rejected in the colour review (docs/specs/11-scene-recipes.md §9a).
// Written by the review page's "Export rejects" button, and honoured by every recipe by rule. Only the
// user takes an entry off it. An entry says what was wrong with a drawing, not only that something was:
// so the same colours never come back for it, and other ones can still be tried.
import { existsSync, readFileSync } from "node:fs";
import {
  emptyList,
  parseList,
  type ListKind,
  type ReviewList,
} from "@autosketch/icons/review-list";
import { isColourName } from "@autosketch/shared";

/**
 * - `colours`: "tabler:nut = Gray", "quickdraw:panda = White + Black".
 * - `scenes`: "tabler:nut = workshop", with a category.
 */
export type Rejects = ReviewList<"colours" | "scenes">;

export const REJECTS_FILE = new URL("../review/rejects.json", import.meta.url);

/** A drawing's key in the tables (tables.ts). */
const KEY = /^([a-z0-9-]+:[a-z0-9-]+|quickdraw:[^/=]+(\/\d+)?)$/;

/** The list's entry for a drawing with those colours, or in that category. */
export const rejectEntry = (key: string, what: string | readonly string[]): string =>
  `${key} = ${typeof what === "string" ? what : what.join(" + ")}`;

export const REJECTS: ListKind<"colours" | "scenes"> = {
  name: "colour rejects",
  keys: ["colours", "scenes"],
  clean: (group, entry) => {
    const [key = "", what = "", ...more] = entry.split(" = ");
    const known =
      group === "colours" ? what.split(" + ").every(isColourName) : /^[a-z]+$/.test(what);
    if (!KEY.test(key) || !known || more.length > 0) {
      const example = group === "colours" ? "tabler:cat = Orange + White" : "tabler:cat = pet";
      throw new Error(`${JSON.stringify(entry)} in ${group} is not like "${example}"`);
    }
    return entry;
  },
};

/** Nothing is rejected before the first export. */
export function readRejects(file: URL = REJECTS_FILE): Rejects {
  return existsSync(file)
    ? parseList(REJECTS, JSON.parse(readFileSync(file, "utf8")))
    : emptyList(REJECTS);
}
