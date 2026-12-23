// The alias file (apps/api/data/aliases.json, spec 04 §3) checked against the deployed categories
// and the served icons.
import {
  isRejected,
  normalizeWord,
  resolveCategory,
  type AliasFile,
  type AliasTable,
} from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import aliasesJson from "../data/aliases.json";
import { matchWord, wordData } from "../lib/words";
import index from "../public/data/index.json";

const table: AliasFile = aliasesJson;
const categories = index.categories.map((c) => c.name);
const compact = (word: string) => normalizeWord(word).replace(/[\s-]/g, "");

describe("aliases.json", () => {
  it("writes alias keys and deny entries in normalized form, sorted, each once", () => {
    for (const list of [Object.keys(table.aliases), Object.keys(table.icons), table.deny]) {
      expect(list.length).toBeGreaterThan(0);
      for (const word of list) expect(normalizeWord(word), word).toBe(word);
      expect(list).toEqual([...new Set(list)].sort());
    }
    const both = Object.keys(table.icons).filter((word) => word in table.aliases);
    expect(both).toEqual([]);
  });

  it("maps every icon alias to a served key", () => {
    const missing = Object.entries(table.icons).filter(([, key]) => !wordData.icons.keys.has(key));
    expect(missing).toEqual([]);
  });

  it("has no alias that never applies: nothing earlier draws its word (spec 08 §2)", () => {
    // Nothing draws a word the review rejected. Its alias may stay in the file.
    const used = ([word]: [string, string]) => !isRejected(word, wordData.deniedWords);
    for (const [word, category] of Object.entries(table.aliases).filter(used)) {
      expect(matchWord(word), word).toEqual({ source: "quickdraw", category, via: "alias" });
    }
    for (const [word, key] of Object.entries(table.icons).filter(used)) {
      expect(matchWord(word), word).toEqual({
        source: "icons",
        key,
        keys: [key],
        via: "icon-alias",
      });
    }
  });

  it("maps every alias to a category, and no alias key is itself a category", () => {
    for (const [key, target] of Object.entries(table.aliases)) {
      expect(categories, `${key} → ${target}`).toContain(target);
      expect(resolveCategory(key, categories, table), key).toEqual({
        category: target,
        via: "alias",
      });
    }
  });

  it("resolves each alias key's plural to the same category by rule 3", () => {
    for (const [key, target] of Object.entries(table.aliases)) {
      expect(resolveCategory(`${key}s`, categories, table), `${key}s`).toEqual({
        category: target,
        via: "plural",
      });
    }
  });

  it("never lets the plural of a denied word through", () => {
    for (const word of table.deny) {
      for (const plural of [`${word}s`, `${word}es`]) {
        expect(resolveCategory(plural, categories, table), plural).toBeNull();
      }
    }
  });

  it("only denies words that are neither categories nor aliases, and that a rule would match", () => {
    const withoutDeny: AliasTable = { aliases: table.aliases, deny: [] };
    for (const word of table.deny) {
      expect(categories.map(normalizeWord), word).not.toContain(word);
      expect(Object.keys(table.aliases), word).not.toContain(word);
      expect(resolveCategory(word, categories, withoutDeny), word).not.toBeNull();
      expect(resolveCategory(word, categories, table), word).toBeNull();
    }
  });
});

describe("the 345 categories", () => {
  it("each resolve to themselves by rule 1", () => {
    for (const category of categories) {
      expect(resolveCategory(category, categories, table)).toEqual({ category, via: "exact" });
    }
  });

  it("have distinct normalized and compact forms, so rules 1 and 4 are never ambiguous", () => {
    expect(new Set(categories.map(normalizeWord)).size).toBe(categories.length);
    expect(new Set(categories.map(compact)).size).toBe(categories.length);
  });
});
