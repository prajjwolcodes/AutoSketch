// Where the parts of a scene go (docs/specs/11-scene-recipes.md §4): the slots as boxes on the
// canvas, and `fitStrokes` to put a drawing in one.
import type { Point, Stroke } from "../drawing";
import { fitStrokes } from "../strokes/fit";
import type { Ground, Slot } from "./recipe";

/** A box in canvas pixels. */
export type Box = { x: number; y: number; width: number; height: number };

/** The slots that are the same box in every scene, as shares of the canvas: left, top, right, bottom. */
export const SLOT_BOXES = {
  main: [0.21, 0.13, 0.79, 0.8],
  "sky-left": [0.02, 0.03, 0.2, 0.25],
  "sky-right": [0.8, 0.03, 0.98, 0.25],
  top: [0.36, 0.01, 0.64, 0.12],
  "ground-left": [0.02, 0.5, 0.2, 0.8],
  "ground-right": [0.8, 0.5, 0.98, 0.8],
} as const satisfies Partial<Record<Slot, readonly [number, number, number, number]>>;

export type BoxSlot = keyof typeof SLOT_BOXES;

/** The ground line's height, as a share of the canvas's: where the subject and the props stand. */
export const GROUND_LINE = 0.8;
/** The horizon's, when there is one behind the ground. */
export const HORIZON_LINE = 0.6;
/** How far the subject's foot is below the line: in water it sinks in a little. */
export const SINK: Partial<Record<Ground, number>> = { water: 0.05 };
/** The subject's box when nothing is under it: in the middle of the canvas. */
const ALONE: Shares = [0.21, 0.12, 0.79, 0.88];
/** And when it is in the air above the ground, or in the water over it. */
const IN_THE_AIR: Shares = [0.21, 0.1, 0.79, 0.74];
/** Where the subject's box starts when something stands on top of it. */
const BELOW_TOP = 0.22;

type Shares = readonly [left: number, top: number, right: number, bottom: number];

/** What a slot's box depends on. */
export type Setting = {
  ground: Ground;
  /** The subject doesn't stand on the ground. */
  floats?: boolean;
  /** Something stands on the subject. */
  topped?: boolean;
};

/** A slot's box for a part of this scale: 1 fills it; more grows it from its outer corner. */
export function slotBox(
  slot: BoxSlot,
  scale: number,
  canvasW: number,
  canvasH: number,
  { ground, floats = false, topped = false }: Setting,
): Box {
  let shares: Shares = SLOT_BOXES[slot];
  if (slot === "main") {
    if (ground === "none") shares = ALONE;
    else if (floats) shares = IN_THE_AIR;
    if (topped) shares = [shares[0], BELOW_TOP, shares[2], shares[3]];
  }
  const [left, top, right, bottom] = shares;
  const sink = slot === "main" ? (SINK[ground] ?? 0) : 0;
  const full = { width: (right - left) * canvasW, height: (bottom - top) * canvasH };
  const width = full.width * scale;
  const height = full.height * scale;
  // Standing parts keep their foot on the line, sky parts their height; growing ones their corner.
  let x = left * canvasW + (full.width - width) / 2;
  if (scale > 1 && slot.endsWith("-left")) x = left * canvasW;
  if (scale > 1 && slot.endsWith("-right")) x = right * canvasW - width;
  let y = top * canvasH + (full.height - height) / 2;
  if (stands(slot, { ground, floats })) y = (bottom + sink) * canvasH - height;
  else if (scale > 1) y = top * canvasH;
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** Whether a drawing in this slot stands on the box's bottom, rather than in its middle. */
export function stands(slot: BoxSlot, { ground, floats = false }: Setting): boolean {
  return slot.startsWith("ground-") || (slot === "main" && ground !== "none" && !floats);
}

/** The drawing as large as the box allows, in its middle, or `standing` on its bottom. */
export function placeIn(
  drawing: { readonly strokes: readonly Stroke[] },
  box: Box,
  standing = false,
): Point[][] {
  const fitted = fitStrokes(drawing, box.width, box.height, 0);
  const lowest = Math.max(...fitted.flat().map((point) => point.y));
  const down = standing ? box.height - 1 - lowest : 0;
  return fitted.map((stroke) => stroke.map(({ x, y }) => ({ x: x + box.x, y: y + box.y + down })));
}

/**
 * Lets a standing drawing down onto the ground's line (a height for each column), to the lowest point
 * of it that is under the drawing. Grass is wavy: a foot that ends above the line leaves a gap, and
 * the ground couldn't close a tree's trunk.
 */
export function letDown(strokes: Point[][], line: readonly number[]): Point[][] {
  const box = boxAround(strokes);
  if (box === null) return strokes;
  const under = line.slice(Math.max(0, box.x), Math.max(0, box.x + box.width));
  const down = Math.max(...under, box.y + box.height - 1) - (box.y + box.height - 1);
  return strokes.map((stroke) => stroke.map(({ x, y }) => ({ x, y: y + down })));
}

/** The box around strokes, whole pixels included. Null without points. */
export function boxAround(strokes: readonly (readonly Point[])[]): Box | null {
  const points = strokes.flat();
  if (points.length === 0) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x + 1, height: Math.max(...ys) - y + 1 };
}
