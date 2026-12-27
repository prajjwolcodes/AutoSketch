// A recipe drawn twice, on our copy of the game's canvas: as AutoSketch draws the word today, and as
// the rich scene, each with the time it takes (docs/specs/11-scene-recipes.md §9).
import {
  autoBrush,
  blankCanvas,
  COLOURS,
  composeScene,
  drawStroke,
  fitStrokes,
  PART_BRUSH,
  planScene,
  planSchedule,
  seededRandom,
  type GameCanvas,
  type Look,
  type Recipe,
  type Scene,
  type Speed,
} from "@autosketch/shared";
import type { Library } from "./library";

/** skribbl.io's canvas (spec 02 §3), and its default draw time in seconds. */
export const CANVAS = { width: 800, height: 600 } as const;
export const DRAW_TIME = 80;

export type Rendered = {
  recipe: Recipe;
  today: { canvas: GameCanvas; ms: Record<Speed, number>; drawing: string };
  rich: { scene: Scene; ms: Record<Speed, number>; composeMs: number };
};

export function render(recipe: Recipe, library: Library, parts: Record<string, Look>): Rendered {
  const { width, height } = CANVAS;
  const brush = autoBrush(width);
  const started = performance.now();
  const scene = composeScene(recipe, {
    width,
    height,
    brush,
    partBrush: PART_BRUSH,
    library: library.drawingsOf,
    parts,
  });
  const composeMs = performance.now() - started;

  // Today's picture is of the same drawing as the rich one's subject, where there is one.
  const drawings = library.drawingsOf(recipe.subject ?? recipe.word);
  const same =
    recipe.subject === undefined ? undefined : drawings.find(({ id }) => id === scene.drawing);
  const drawing = same ?? drawings[0];
  if (drawing === undefined) throw new Error(`no drawing for "${recipe.word}"`);
  const canvas = blankCanvas(width, height);
  const strokes = fitStrokes({ strokes: [...drawing.strokes] }, width, height);
  for (const stroke of strokes) drawStroke(canvas, stroke, brush, COLOURS.Black);

  const today = (speed: Speed) =>
    planSchedule(strokes, { secondsLeft: DRAW_TIME, speed, random: seededRandom(1) }).estimatedMs;
  const rich = (speed: Speed) =>
    planScene(scene.steps, { secondsLeft: DRAW_TIME, speed, random: seededRandom(1) }).estimatedMs;
  return {
    recipe,
    today: { canvas, drawing: drawing.id, ms: { fast: today("fast"), natural: today("natural") } },
    rich: { scene, composeMs, ms: { fast: rich("fast"), natural: rich("natural") } },
  };
}
