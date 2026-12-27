// A scene's steps made to fit the turn (docs/specs/11-scene-recipes.md §7), and an outline as steps, for
// a Combination word of which only one part has a recipe.
import type { Point } from "../drawing";
import type { BrushSize } from "../messages";
import { planSchedule, type DrawPlan, type ScheduleOptions } from "../strokes/schedule";
import type { SceneStep } from "./compose";

/** The brush for the parts around the subject. */
export const PART_BRUSH: BrushSize = 4;

/** `steps`: for each of the plan's strokes, what to choose for it. A fill is a stroke of one point. */
export type ScenePlan = DrawPlan & { steps: SceneStep[] };

/**
 * `planSchedule` for a scene: what surrounds the subject is left out first if time is short, from the
 * highest number down, before anything is simplified.
 */
export function planScene(
  steps: readonly SceneStep[],
  options: Omit<ScheduleOptions, "priorities" | "changes">,
): ScenePlan {
  const pen = ({ tool, colour, size }: SceneStep) => `${tool} ${colour} ${size ?? ""}`;
  const plan = planSchedule(
    steps.map(({ points }) => points),
    {
      ...options,
      priorities: steps.map(({ priority }) => priority),
      changes: steps.map((step, i) => i === 0 || pen(step) !== pen(steps[i - 1] ?? step)),
    },
  );
  return { ...plan, steps: (plan.kept ?? []).flatMap((i) => steps[i] ?? []) };
}

/** Today's outline, as a scene's steps. */
export function outlineSteps(strokes: readonly Point[][], size: BrushSize): SceneStep[] {
  return strokes.map((points) => ({
    layer: "subject",
    what: "outline",
    priority: 0,
    tool: "brush",
    colour: "Black",
    size,
    points,
  }));
}
