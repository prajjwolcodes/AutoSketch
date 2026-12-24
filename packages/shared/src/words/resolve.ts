// Word → drawing: a Quick, Draw! category (docs/specs/04-backend-api.md §3) or an icon key
// (docs/specs/08-icon-source.md §2), in the order of `resolveWord`.
import type { IconVia, QuickDrawVia } from "../api";
import type { IconIndex } from "../data";
import { normalizeWord } from "./normalize";

/** The Quick, Draw! part of the alias file. Keys and entries are in normalized form. */
export type AliasTable = {
  /** skribbl.io word → category name exactly as in categories.txt. */
  aliases: Record<string, string>;
  /** Words that never match, whatever a rule would give (e.g. "dog house" → "house" via rule 5). */
  deny: readonly string[];
};

/** The alias file, `apps/api/data/aliases.json`. */
export type AliasFile = AliasTable & {
  /** skribbl.io word (normalized) → served icon key, for words no icon is named after *(v1.2)*. */
  icons: Record<string, string>;
};

export type Resolution = { category: string; via: QuickDrawVia };

/** Rule 5 only applies to phrases of 2 up to this many words. */
export const MAX_PARTIAL_WORDS = 3;

/** What `resolveCategory` looks a word up in. Every word in it is normalized. */
type Lookup = {
  denied: ReadonlySet<string>;
  /** Category → its name as in the list. */
  names: ReadonlyMap<string, string>;
  /** The same without spaces and hyphens (rule 4). */
  compactNames: ReadonlyMap<string, string>;
  /** Alias → category. One that is not in the list is ignored (the alias file test catches it). */
  targets: ReadonlyMap<string, string>;
};

/** Each alias table's last lookup, with the category list it was made for. */
const lookups = new WeakMap<AliasTable, { categories: readonly string[]; lookup: Lookup }>();

/** Made once for a list and a table, not for every word: that took 35 times as long. */
function lookupFor(categories: readonly string[], aliases: AliasTable): Lookup {
  const last = lookups.get(aliases);
  if (last?.categories === categories) return last.lookup;
  const names = new Map<string, string>();
  const compactNames = new Map<string, string>();
  for (const category of categories) {
    const key = normalizeWord(category);
    setOnce(names, key, category);
    setOnce(compactNames, compact(key), category);
  }
  const targets = new Map<string, string>();
  for (const [key, target] of Object.entries(aliases.aliases)) {
    setOnce(targets, normalizeWord(key), normalizeWord(target));
  }
  const denied = new Set(aliases.deny.map(normalizeWord));
  const lookup = { denied, names, compactNames, targets };
  lookups.set(aliases, { categories, lookup });
  return lookup;
}

/** Of two entries with the same key, the first counts. */
function setOnce(map: Map<string, string>, key: string, value: string): void {
  if (!map.has(key)) map.set(key, value);
}

/**
 * Finds the category for a skribbl.io word. All comparisons are between normalized forms; the
 * result is the category name as given in `categories`. A denied word, or the plural of one
 * ("sea lions" for "sea lion"), returns null at once; otherwise the rules are tried in order:
 * 1. exact: the word is a category;
 * 2. alias: the alias table maps the word to a category;
 * 3. plural: the word minus a final "s", minus a final "es", or plus "s" is a category or an
 *    alias key (for each form in that order, a category before an alias);
 * 4. compact: the word without spaces and hyphens equals a category without them;
 * 5. partial: a phrase of 2–3 space-separated words whose last word is a category on its own.
 * No match: null. `categories` and `aliases` must not be changed after the first call with them.
 */
export function resolveCategory(
  word: string,
  categories: readonly string[],
  aliases: AliasTable,
): Resolution | null {
  const normal = normalizeWord(word);
  if (normal === "") return null;
  const { denied, names, compactNames, targets } = lookupFor(categories, aliases);
  if (denied.has(normal) || singularForms(normal).some((form) => denied.has(form))) return null;

  const found = (via: QuickDrawVia, key: string, from = names): Resolution | null => {
    const category = from.get(key);
    return category === undefined ? null : { category, via };
  };
  const viaAlias = (via: QuickDrawVia, key: string): Resolution | null => {
    const target = targets.get(key);
    return target === undefined ? null : found(via, target);
  };

  // 1. Exact.
  const exact = found("exact", normal);
  if (exact) return exact;

  // 2. Alias.
  const alias = viaAlias("alias", normal);
  if (alias) return alias;

  // 3. Singular/plural, of a category or of an alias key ("kittens" → kitten → cat).
  for (const form of pluralForms(normal)) {
    const plural = found("plural", form) ?? viaAlias("plural", form);
    if (plural) return plural;
  }

  // 4. Compact: without spaces and hyphens.
  const compacted = found("compact", compact(normal), compactNames);
  if (compacted) return compacted;

  // 5. Partial: the last word of a short phrase, if it is a category by itself. In English
  // compounds the last word is usually the head ("polar bear" is a bear, a "cow boy" is not a cow).
  const words = normal.split(" ");
  const last = words.at(-1);
  if (last !== undefined && words.length >= 2 && words.length <= MAX_PARTIAL_WORDS) {
    return found("partial", last);
  }
  return null;
}

/** Rule 3's candidates, in the order tried: minus "s", minus "es", plus "s". */
function pluralForms(word: string): string[] {
  return [...singularForms(word), `${word}s`];
}

/** The word minus a final "s", then minus a final "es" (where it has them). */
function singularForms(word: string): string[] {
  const forms: string[] = [];
  if (word.endsWith("s")) forms.push(word.slice(0, -1));
  if (word.endsWith("es")) forms.push(word.slice(0, -2));
  return forms.filter((form) => form !== "");
}

function compact(word: string): string {
  return word.replace(/[\s-]/gu, "");
}

/** An icon word's `category` starts with this (spec 08 §5): `icons:lock`. */
export const ICON_CATEGORY_PREFIX = "icons:";

/** What icon matching needs from the icon index (spec 08 §4). */
export type IconKeys = {
  /** Every served key. */
  keys: ReadonlySet<string>;
};

/** Everything `resolveWord` looks at. */
export type WordData = {
  /** Quick, Draw! category names, as in categories.txt. */
  categories: readonly string[];
  aliases: AliasTable;
  icons: IconKeys;
  /** The alias file's `icons`: normalized word → icon key. A key that isn't served is ignored. */
  iconAliases: ReadonlyMap<string, string>;
  /** Normalized words the review rejected: nothing draws them, nor their plurals (`isRejected`). */
  deniedWords: ReadonlySet<string>;
  /**
   * A word containing this matches nothing (spec 07 §6): skribbl.io's Combination joiner, "+",
   * which the API passes. Must not be empty.
   */
  joiner: string;
};

/**
 * skribbl.io joins a Combination-mode word's two parts with this (spec 02 §2; the extension's copy is
 * `COMBINATION_JOINER` in its `skribbl/selectors.ts`). A word containing it never matches (spec 04
 * §3, spec 07 §6): v1.1 sends each part on its own, and a v1.0 copy sending the joined word would
 * otherwise get a wrong drawing ("eye+baseball bat" → bat).
 */
export const COMBINATION_JOINER = "+";

/** The API's data files `resolveWord` reads, as they are parsed (spec 04 §2, spec 08 §4). */
export type WordDataFiles = {
  /** `public/data/index.json` (`DataIndex`): the categories with a data file, by name. */
  index: { categories: readonly { name: string }[] };
  /** `data/aliases.json`. */
  aliases: AliasFile;
  /** `public/data/icons/index.json`: the served keys and the denied words. */
  icons: Pick<IconIndex, "keys" | "deniedWords">;
};

/**
 * `resolveWord`'s data from the API's files. The API's word routes and the icon pipeline's coverage
 * report and review page all build it here, so they match every word the same way (T8.12).
 */
export function wordDataFrom(files: WordDataFiles): WordData {
  return {
    categories: files.index.categories.map((category) => category.name),
    aliases: { aliases: files.aliases.aliases, deny: files.aliases.deny },
    icons: { keys: new Set(files.icons.keys) },
    iconAliases: new Map(
      Object.entries(files.aliases.icons).map(([word, key]) => [normalizeWord(word), key]),
    ),
    deniedWords: new Set(files.icons.deniedWords),
    joiner: COMBINATION_JOINER,
  };
}

export type WordMatch =
  | { source: "quickdraw"; category: string; via: QuickDrawVia }
  | {
      source: "icons";
      /** The key a turn's first drawing comes from. */
      key: string;
      /** Every served key the word's drawings come from, `key` first *(v1.2)*. */
      keys: string[];
      via: IconVia;
    };

/** The word as an icon key (spec 08 §2): normalized (spec 04 §3), spaces → hyphens. */
export function iconKey(word: string): string {
  return normalizeWord(word).replace(/ /g, "-");
}

export type IconKeyForm = { key: string; via: "exact" | "plural" };

/**
 * The keys tried for a word, in order: the key; minus a final "s"; minus a final "es"; plus "s"
 * (as spec 04 §3 rule 3). Only whole keys match: "car" never reaches `car-crash`.
 */
export function iconKeyForms(word: string): IconKeyForm[] {
  const key = iconKey(word);
  if (key === "") return [];
  const forms: IconKeyForm[] = [{ key, via: "exact" }];
  if (key.endsWith("s") && key.length > 1) forms.push({ key: key.slice(0, -1), via: "plural" });
  if (key.endsWith("es") && key.length > 2) forms.push({ key: key.slice(0, -2), via: "plural" });
  forms.push({ key: `${key}s`, via: "plural" });
  return forms;
}

/** The word's key forms that are served, in the order tried: "heart" → heart, hearts. */
export function servedKeys(word: string, icons: IconKeys): string[] {
  return iconKeyForms(word)
    .map(({ key }) => key)
    .filter((key) => icons.keys.has(key));
}

/**
 * The icon keys aliases give the word, in the order tried: its own alias's, then its singular's and
 * plural's (as rule 3). `resolveWord` uses the first that is served.
 */
export function iconAliasTargets(word: string, iconAliases: WordData["iconAliases"]): string[] {
  const normal = normalizeWord(word);
  return [normal, ...pluralForms(normal)].flatMap((form) => iconAliases.get(form) ?? []);
}

/**
 * Words that look like the plural of another word but aren't: "news" isn't several of "new", nor
 * "shorts" of "short", and several pieces of "cloth" are "cloths".
 */
const NOT_PLURALS: ReadonlySet<string> = new Set(["clothes", "news", "shorts"]);

/**
 * The words whose reject leaves `word` without a drawing (spec 04 §3), normalized: itself, then each
 * one it can be the regular plural of, all of them with spaces and with hyphens. "Rings" → rings,
 * ring; "knives" → …, knife; "T-shirt" → t-shirt, t shirt. Some are no words at all ("kniv"), and
 * then nobody can have rejected them.
 */
export function rejectForms(word: string): string[] {
  const normal = normalizeWord(word);
  const forms = [normal];
  if (!NOT_PLURALS.has(normal)) {
    forms.push(...singularForms(normal));
    if (normal.endsWith("ies")) forms.push(`${normal.slice(0, -3)}y`);
    if (normal.endsWith("ves")) forms.push(`${normal.slice(0, -3)}f`);
    if (normal.endsWith("ives")) forms.push(`${normal.slice(0, -3)}fe`);
  }
  // The game's list has both "Machu Picchu" and "Machu-Picchu".
  const spellings = (form: string) => [form, form.replace(/-/g, " "), form.replace(/ /g, "-")];
  return [...new Set(forms.flatMap(spellings))];
}

/** The word is rejected, spelled with spaces or hyphens, or it is the plural of a rejected word. */
export function isRejected(word: string, deniedWords: ReadonlySet<string>): boolean {
  return rejectForms(word).some((form) => deniedWords.has(form));
}

/**
 * What a word draws, in spec 08 §2's order:
 * 1. a word containing the Combination joiner matches nothing (the extension splits it);
 * 2. nor does a rejected word or its plural, whatever could draw it;
 * 3. the alias file's deny list stops the Quick, Draw! rules only (inside `resolveCategory`);
 * 4. Quick, Draw! rules 1–4 (exact, alias, plural, compact);
 * 5. an icon key: the word's own name, or its singular or plural;
 * 6. an icon alias;
 * 7. Quick, Draw! rule 5 (partial);
 * 8. null.
 */
export function resolveWord(word: string, data: WordData): WordMatch | null {
  if (data.joiner === "") throw new RangeError("the Combination joiner must not be empty");
  if (word.includes(data.joiner)) return null;
  if (isRejected(word, data.deniedWords)) return null;
  const quickdraw = resolveCategory(word, data.categories, data.aliases);
  if (quickdraw !== null && quickdraw.via !== "partial")
    return { source: "quickdraw", ...quickdraw };
  const keys = servedKeys(word, data.icons);
  if (keys[0] !== undefined) return { source: "icons", key: keys[0], keys, via: "icon" };
  const key = iconAliasTargets(word, data.iconAliases).find((k) => data.icons.keys.has(k));
  if (key !== undefined) return { source: "icons", key, keys: [key], via: "icon-alias" };
  return quickdraw === null ? null : { source: "quickdraw", ...quickdraw };
}
