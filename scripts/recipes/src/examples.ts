// Each category's example words drawn by rule (docs/specs/11-scene-recipes.md §8b).
import type { Look } from "@autosketch/shared";
import type { Example } from "./categories-page";
import type { Library } from "./library";
import { render } from "./render";
import { makeRules } from "./rules";
import type { Tables } from "./tables";

export function drawExamples(
  tables: Tables,
  library: Library,
  parts: Record<string, Look>,
): Map<string, Example[]> {
  const rules = makeRules(tables, library);
  return new Map(
    tables.templates.map(({ name, examples }) => [
      name,
      examples.map((word) => {
        const [first] = rules.recipesOf(word);
        if (first === undefined) throw new Error(`${name}: no recipe for "${word}"`);
        const { recipe, source } = first;
        return { recipe, rendered: render(recipe, library, parts), source };
      }),
    ]),
  );
}
