// The recipes and the parts book as committed, each recipe checked (docs/specs/11-scene-recipes.md §2, §8).
import { readFileSync } from "node:fs";
import { parseRecipe, type Look, type Recipe } from "@autosketch/shared";
import type { Library } from "./library";

const DATA = new URL("../data/", import.meta.url);

const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, DATA), "utf8"));

export type Dropped = { word: string; problems: string[] };

/** Sorts recipes into those that pass the check, and the rest with what is wrong with them. */
export function sortRecipes(
  values: readonly unknown[],
  library: Library,
): { recipes: Recipe[]; dropped: Dropped[] } {
  const recipes: Recipe[] = [];
  const dropped: Dropped[] = [];
  values.forEach((value, i) => {
    const { recipe, problems } = parseRecipe(value, library.isLibraryWord);
    if (recipe !== null) recipes.push(recipe);
    else
      dropped.push({
        word: String((value as { word?: unknown } | null)?.word ?? `#${i}`),
        problems,
      });
  });
  return { recipes, dropped };
}

export function readRecipes(library: Library) {
  const values = read("recipes.json");
  if (!Array.isArray(values)) throw new Error("recipes.json: not a list");
  return sortRecipes(values, library);
}

/** How the usual props are drawn. A word or a drawing the library doesn't have stops the run. */
export function readParts(library: Library): Record<string, Look> {
  const parts = read("parts.json") as Record<string, Look>;
  for (const [word, look] of Object.entries(parts)) {
    const recipe = { word: "part", props: [{ word, slot: "main", scale: 1, ...look }] };
    const problems: string[] = [...parseRecipe(recipe, library.isLibraryWord).problems];
    const ids = new Set(library.drawingsOf(word).map(({ id }) => id));
    const unknown = (look.drawings ?? []).filter((id) => !ids.has(id));
    if (unknown.length > 0) problems.push(`no drawing ${unknown.join(", ")}`);
    if (problems.length > 0) throw new Error(`parts.json, "${word}": ${problems.join("; ")}`);
  }
  return parts;
}
