// The automatic filter (docs/specs/08-icon-source.md §2): icons that stand for something as a
// symbol (arrows, letters, UI…) and icons with lettering in them are never used. What is left goes
// to the review by eye (§8), whose rejects are in review/deny.json.
import { readFile } from "node:fs/promises";
import type { UpstreamMeta } from "./upstream";

/**
 * Per set, the upstream categories that hold symbols, notation and interface glyphs rather than
 * pictures of things. An icon is excluded when **every** category it has is on its set's list, so
 * one also filed under a concrete category ("objects", "food-beverage") stays. Tabler gives each
 * icon one category, Lucide and Phosphor several.
 */
export const SYMBOLIC_CATEGORIES: Readonly<Record<string, readonly string[]>> = {
  tabler: [
    "Arrows",
    "Badges",
    "Brand",
    "Charts",
    "Currencies",
    "Database",
    "Development",
    "Extensions",
    "Laundry",
    "Letters",
    "Logic",
    "Math",
    "Numbers",
    "Symbols",
    "System",
    "Text",
    "Version control",
    "Zodiac",
  ],
  lucide: [
    "account",
    "arrows",
    "charts",
    "connectivity",
    "cursors",
    "development",
    "files",
    "layout",
    "letters-digits",
    "math",
    "notifications",
    "social",
    "text",
  ],
  ph: ["arrows", "brands", "editor", "system"],
};

/**
 * Name tokens that mean the icon shows letters or digits: a single letter ("a-b", "letter-x"),
 * a number or a code with digits ("24-hours", "3d", "4k", "mp3"), or one of these words.
 * "Lettering" is letters and digits of any script, and currency signs (most are letters with a
 * stroke); punctuation and math signs (*, #, ∅, </>) are not, and are left to the review.
 */
const LETTERING_WORDS = new Set([
  // writing and characters
  "abc",
  "alphabet",
  "ampersand",
  "braces",
  "brackets",
  "copyright",
  "font",
  "heading",
  "language",
  "languages",
  "letter",
  "letters",
  "number",
  "numbers",
  "parentheses",
  "pilcrow",
  "quote",
  "quotes",
  "registered",
  "subscript",
  "superscript",
  "text",
  "trademark",
  "translate",
  "typography",
  // currency signs, which are letters or letter-like
  "bitcoin",
  "currency",
  "dollar",
  "euro",
  "franc",
  "lira",
  "peso",
  "ruble",
  "rupee",
  "yen",
  "yuan",
  // Greek letters
  "omega",
  "pi",
  "sigma",
  // abbreviations these sets draw as letters
  "ai",
  "api",
  "ar",
  "atm",
  "css",
  "csv",
  "doc",
  "gif",
  "hd",
  "html",
  "jpg",
  "js",
  "json",
  "nft",
  "pdf",
  "png",
  "sd",
  "sos",
  "sql",
  "svg",
  "tm",
  "txt",
  "uhd",
  "vr",
  "xls",
  "xml",
  "zip",
]);

/** Names whose single letter describes a shape, not lettering. */
const LETTER_SHAPES = new Set(["t-shirt", "u-turn", "x-ray"]);

/**
 * The token of an icon name that shows it has lettering, or null. A number as the last of several
 * tokens is a variant ("rows-2", "a-b-2" is caught by its letters), and "3x3" is a size, so
 * neither counts.
 */
export function letteringToken(icon: string): string | null {
  const tokens = icon.split("-");
  for (const [i, token] of tokens.entries()) {
    if (/^[a-z]$/.test(token) && !LETTER_SHAPES.has(icon)) return token;
    if (/^\d+$/.test(token) && (tokens.length === 1 || i < tokens.length - 1)) return token;
    if (/^\d+x\d+$/.test(token)) continue;
    if (/^\d+[a-z]+$/.test(token) || /^[a-z]{1,2}\d+$/.test(token)) return token;
    if (LETTERING_WORDS.has(token)) return token;
  }
  return null;
}

export type Exclusion =
  { kind: "category"; categories: string[] } | { kind: "lettering"; why: string };

export type IconFilter = (prefix: string, icon: string) => Exclusion | null;

/**
 * `data/lettering.json`: icons with letters or digits that their names don't show, found by
 * looking at every candidate for a list word, `"<set>:<icon>": "<what it shows>"`.
 */
export type LetteringList = Record<string, string>;

const LETTERING_FILE = new URL("../data/lettering.json", import.meta.url);

export async function readLetteringList(): Promise<LetteringList> {
  const json = JSON.parse(await readFile(LETTERING_FILE, "utf8")) as { icons?: unknown };
  const icons = json.icons;
  if (typeof icons !== "object" || icons === null || Array.isArray(icons)) {
    throw new Error("data/lettering.json: expected { icons: { <set>:<icon>: <text> } }");
  }
  for (const [id, why] of Object.entries(icons)) {
    if (!/^[a-z0-9-]+:[a-z0-9-]+$/.test(id) || typeof why !== "string" || why === "") {
      throw new Error(`data/lettering.json: bad entry ${JSON.stringify(id)}`);
    }
  }
  return icons as LetteringList;
}

/**
 * The filter for the given sets. A set without upstream metadata (a set compared with --extra)
 * gets only the lettering rules; an icon its upstream doesn't list keeps no category, so only the
 * lettering rules apply to it either.
 */
export function makeFilter(
  upstream: Readonly<Record<string, UpstreamMeta>>,
  lettering: LetteringList,
): IconFilter {
  return (prefix, icon) => {
    const symbolic = SYMBOLIC_CATEGORIES[prefix] ?? [];
    const categories = upstream[prefix]?.icons.get(icon)?.categories ?? [];
    if (categories.length > 0 && categories.every((c) => symbolic.includes(c))) {
      return { kind: "category", categories };
    }
    const listed = lettering[`${prefix}:${icon}`];
    if (listed !== undefined) return { kind: "lettering", why: `shows ${listed}` };
    const token = letteringToken(icon);
    if (token !== null) return { kind: "lettering", why: `name has "${token}"` };
    return null;
  };
}

export function describeExclusion(exclusion: Exclusion): string {
  return exclusion.kind === "category"
    ? `category ${exclusion.categories.join(" + ")}`
    : `lettering: ${exclusion.why}`;
}
