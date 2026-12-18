// The alias file (apps/api/data/aliases.json, spec 04 §3) checked against the deployed categories.
import { normalizeWord, resolveCategory, type AliasTable } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import aliasesJson from "../data/aliases.json";
import index from "../public/data/index.json";

const table: AliasTable = aliasesJson;
const categories = index.categories.map((c) => c.name);
const compact = (word: string) => normalizeWord(word).replace(/[\s-]/g, "");

describe("aliases.json", () => {
  it("writes alias keys and deny entries in normalized form", () => {
    for (const word of [...Object.keys(table.aliases), ...table.deny]) {
      expect(normalizeWord(word), word).toBe(word);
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
