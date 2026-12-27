// Rich drawings in the background worker (docs/specs/11-scene-recipes.md §10): checking the recipes that
// the API sends, and composing a scene for the page's canvas, so that the game's page never waits for it.
import {
  composeScene,
  parseRecipe,
  PART_BRUSH,
  type LibraryDrawing,
  type Look,
  type Recipe,
  type SceneParts,
  type SceneRequest,
  type TurnScene,
  type WordScenes,
} from "@autosketch/shared";
import { isDrawing, record } from "./check";

/** The answer's `scenes`, without what isn't valid; null if no recipe is left. */
export function readScenes(value: unknown): WordScenes | null {
  const { byHand, byRule, parts } = record(value);
  const drawings: Record<string, LibraryDrawing[]> = {};
  for (const [word, list] of Object.entries(record(record(parts).drawings))) {
    if (Array.isArray(list)) drawings[word] = list.filter(isDrawing);
  }
  const check = (recipe: unknown): Recipe[] => {
    const { subject } = record(recipe);
    const known = (word: string) => word === subject || Object.hasOwn(drawings, word);
    const parsed = parseRecipe(recipe, known).recipe;
    return parsed === null ? [] : [parsed];
  };
  const recipes = (list: unknown): Recipe[] => (Array.isArray(list) ? list.flatMap(check) : []);
  const looks: SceneParts["looks"] = {};
  for (const [word, look] of Object.entries(record(record(parts).looks))) {
    // Checked as the part of a scene that it is for.
    const part = { slot: "main", scale: 1, ...record(look), word };
    const { recipe } = parseRecipe({ word: "part", props: [part] }, () => true);
    if (recipe !== null) looks[word] = look as Look;
  }
  const scenes = { byHand: recipes(byHand), byRule: recipes(byRule), parts: { looks, drawings } };
  return scenes.byHand.length + scenes.byRule.length === 0 ? null : scenes;
}

/**
 * What to press for a recipe on this canvas. `own`: the word's drawing that it is for, if its subject is
 * one. Null if there is nothing to draw it with, or if composing fails: the word is then drawn as an
 * outline.
 */
export function composeTurnScene(
  recipe: Recipe,
  own: LibraryDrawing | null,
  { looks, drawings }: SceneParts,
  { width, height, brush, alone }: SceneRequest,
): TurnScene | null {
  try {
    const { drawing, steps } = composeScene(recipe, {
      width,
      height,
      brush,
      partBrush: PART_BRUSH,
      library: (word) => [
        ...(Object.hasOwn(drawings, word) ? (drawings[word] ?? []) : []),
        ...(own !== null && word === recipe.subject ? [own] : []),
      ],
      parts: looks,
      alone: alone === true,
    });
    return drawing === null ? null : { width, height, steps };
  } catch {
    return null;
  }
}
