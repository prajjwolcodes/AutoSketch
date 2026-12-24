// Each category's example words drawn by rule (docs/specs/11-scene-recipes.md §8b).
import type { Look } from "@autosketch/shared";
import type { Example } from "./categories-page";
import type { Library } from "./library";
import { render } from "./render";
import { ruleRecipe, type Tables } from "./rules";

export function drawExamples(
  tables: Tables,
  library: Library,
  parts: Record<string, Look>,
): Map<string, Example[]> {
  return new Map(
    tables.templates.map(({ name, examples, colours }) => [
      name,
      examples.map((word) => {
        const recipe = ruleRecipe(word, tables, library);
        if (recipe === null) throw new Error(`${name}: no recipe for "${word}"`);
        const other = colours === undefined ? "no" : "category";
        const coloured = Object.hasOwn(tables.colours, word) ? "table" : other;
        return { recipe, rendered: render(recipe, library, parts), coloured };
      }),
    ]),
  );
}
