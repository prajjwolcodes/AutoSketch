// A drawing's closed areas as text, for whoever writes its recipe (docs/specs/11-scene-recipes.md §8a).
// By the composer's own code and in the subject's own place, so the ranks and the spots printed are
// the ones that a recipe's fills will find.
import {
  autoBrush,
  boxAround,
  closedAreas,
  GROUND_LINE,
  groundLine,
  letDown,
  outlineOf,
  placeIn,
  slotBox,
  stands,
  type Ground,
  type LibraryDrawing,
  type Spot,
} from "@autosketch/shared";
import { CANVAS } from "./render";

export type Area = {
  /** 1 is the largest. A recipe can name the first three by rank, and any by a spot. */
  rank: number;
  /** Its share of the drawing's box, in percent. */
  percent: number;
  /** In the drawing's box, 0 to 1, like a recipe's spots. */
  from: Spot;
  to: Spot;
  centroid: Spot;
  /** Where the fill tool would press. The centroid of a bent area may lie outside it. */
  press: Spot;
};

export type Setting = { ground: Ground; floats: boolean };

export function areasOf(drawing: LibraryDrawing, { ground, floats }: Setting): Area[] {
  const { width, height } = CANVAS;
  const brush = autoBrush(width);
  const standing = stands("main", { ground, floats });
  const row = standing && ground !== "none" ? groundLine(ground, GROUND_LINE, width, height) : null;
  const placed = placeIn(drawing, slotBox("main", 1, width, height, { ground, floats }), standing);
  const strokes = row === null ? placed : letDown(placed, row);
  const box = boxAround(strokes);
  if (box === null) return [];
  const outline = outlineOf(strokes, box, brush, row);

  const spot = (x: number, y: number): Spot => ({
    x: (x + outline.x - box.x) / Math.max(1, box.width - 1),
    y: (y + outline.y - box.y) / Math.max(1, box.height - 1),
  });
  const sums = outline.regions.map(() => ({ x: 0, y: 0 }));
  outline.at.forEach((place, i) => {
    const sum = sums[place];
    if (sum === undefined) return;
    sum.x += i % outline.width;
    sum.y += Math.floor(i / outline.width);
  });
  return closedAreas(outline).flatMap((place, i) => {
    const region = outline.regions[place];
    const sum = sums[place];
    if (region === undefined || sum === undefined) return [];
    return {
      rank: i + 1,
      percent: (region.area / (box.width * box.height)) * 100,
      from: spot(region.minX, region.minY),
      to: spot(region.maxX, region.maxY),
      centroid: spot(sum.x / region.area, sum.y / region.area),
      press: spot(region.point.x, region.point.y),
    };
  });
}

const at = ({ x, y }: Spot) => `${x.toFixed(2)},${y.toFixed(2)}`;

/** One line per area; a line of its own if there is none. */
export function describe(drawing: LibraryDrawing, place: number, setting: Setting): string {
  const areas = areasOf(drawing, setting);
  const head = `  [${place}] ${drawing.id}: ${areas.length === 0 ? "no closed area" : `${areas.length} closed`}`;
  const lines = areas.map(
    ({ rank, percent, from, to, centroid, press }) =>
      `      ${String(rank).padStart(2)}  ${percent.toFixed(1).padStart(5)}%  box ${at(from)} to ${at(to)}  centroid ${at(centroid)}  press ${at(press)}`,
  );
  return [head, ...lines].join("\n");
}
