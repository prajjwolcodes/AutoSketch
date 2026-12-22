// Brush size (docs/specs/03-drawing-engine.md §4).
import type { BrushSize } from "../messages";

/** The preset for a canvas `canvasW` pixels wide (its `width` attribute): 4 below 600, else 10. */
export function autoBrush(canvasW: number): BrushSize {
  return canvasW < 600 ? 4 : 10;
}

/** The size to select: the user's setting, or `autoBrush` when it is `"auto"`. */
export function resolveBrush(setting: "auto" | BrushSize, canvasW: number): BrushSize {
  return setting === "auto" ? autoBrush(canvasW) : setting;
}
