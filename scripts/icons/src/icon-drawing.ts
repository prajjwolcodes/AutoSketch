// One icon → one drawing (docs/specs/08-icon-source.md §3–4).
import type { Stroke } from "@autosketch/shared";
import { parseBody, UnsupportedSvgError, type Paint } from "./svg-body";
import { iconSize, type IconifyJson } from "./sets";
import { toDrawing, type DrawingResult } from "./to-drawing";

/** Flattening step: the icon's larger side ÷ this, so about 2 units of the 256 box per segment. */
export const STEPS_PER_SIDE = 128;

export type IconDrawing =
  | {
      ok: true;
      strokes: Stroke[];
      points: number;
      epsilon: number;
      /** Fill when any shape is a filled area, so its polylines are outlines, not centerlines. */
      paint: Paint;
    }
  | {
      ok: false;
      reason: "unsupported" | "no-icon" | Extract<DrawingResult, { ok: false }>["reason"];
      detail?: string;
    };

export function iconDrawing(json: IconifyJson, name: string): IconDrawing {
  const icon = json.icons[name];
  if (icon === undefined) return { ok: false, reason: "no-icon" };
  const { width, height } = iconSize(json, name);
  try {
    const box = { width, height };
    const shapes = parseBody(icon.body, Math.max(width, height) / STEPS_PER_SIDE, box);
    const drawing = toDrawing(shapes.flatMap((s) => s.polylines.map((line) => line.points)));
    if (!drawing.ok)
      return {
        ok: false,
        reason: drawing.reason,
        detail: `${drawing.strokes} strokes, ${drawing.points} points`,
      };
    const paint: Paint = shapes.some((s) => s.paint === "fill") ? "fill" : "stroke";
    return {
      ok: true,
      strokes: drawing.strokes,
      points: drawing.points,
      epsilon: drawing.epsilon,
      paint,
    };
  } catch (error) {
    if (error instanceof UnsupportedSvgError || error instanceof SyntaxError) {
      return { ok: false, reason: "unsupported", detail: error.message };
    }
    throw error;
  }
}
