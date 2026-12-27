// From a recipe to what to press on the canvas (docs/specs/11-scene-recipes.md §3–§6). Every step is
// tried on our copy of the game's canvas first, so a fill that would run out is never sent.
import type { Point, Stroke } from "../drawing";
import type { Raster } from "../image/paper";
import type { BrushSize } from "../messages";
import { DEFAULT_MARGIN_RATIO } from "../strokes/fit";
import { seededRandom } from "../strokes/random";
import { rdpSimplify } from "../strokes/simplify";
import {
  blankCanvas,
  drawStroke,
  FILL_TOLERANCE,
  fillArea,
  paintArea,
  type GameCanvas,
} from "./game-canvas";
import { COLOUR_NAMES, COLOURS, type ColourName } from "./palette";
import { drawPrimitive, groundLine, GROUND_STYLES, PRIMITIVE_STYLES } from "./primitives";
import type { Ground, Look, Recipe, RecipeFill, RecipePart, RegionName } from "./recipe";
import { regionsOf, type Regions } from "./regions";
import {
  boxAround,
  GROUND_LINE,
  HORIZON_LINE,
  letDown,
  placeIn,
  SLOT_BOXES,
  slotBox,
  stands,
  type Box,
  type Setting,
} from "./slots";

export type LibraryDrawing = { readonly id: string; readonly strokes: readonly Stroke[] };

export type Layer = "background" | "subject" | "fills" | "context" | "details";

/** One press of the brush or the fill tool, with the moves that follow it. */
export type SceneStep = {
  layer: Layer;
  /** What it draws: "sun", "grass", "rain". */
  what: string;
  /** When time is short: 0 stays, and of the others the highest goes first (§7). */
  priority: number;
  tool: "brush" | "fill";
  colour: ColourName;
  /** For the brush. */
  size?: BrushSize;
  /** For the fill, one point. */
  points: Point[];
  /** For a fill: the colour that it paints over. */
  over?: ColourName;
  /** For a ground's fill: it mustn't rise above this row (§5). */
  lowestTop?: number;
};

export type SkippedFill = { what: string; region: string; colour: ColourName; why: string };

export type Scene = {
  steps: SceneStep[];
  /** Fills left out, and why. */
  skipped: SkippedFill[];
  /** Parts left out: no drawing, or no room. */
  missing: string[];
  /**
   * The id of the drawing used for the subject, or for the first prop without one. Null if the library
   * has none that the recipe names: then the scene lacks what it is about, and isn't for drawing.
   */
  drawing: string | null;
  /** How it will look. */
  canvas: GameCanvas;
};

export type ComposeOptions = {
  width: number;
  height: number;
  /** The subject's brush. */
  brush: BrushSize;
  /** The brush for the smaller parts. */
  partBrush: BrushSize;
  /** A library word's drawings, best first. */
  library: (word: string) => readonly LibraryDrawing[];
  /** How the usual props are drawn, where the recipe doesn't say (§2a). */
  parts?: Readonly<Record<string, Look>>;
  /** Moves the scattered parts. */
  seed?: number;
  /**
   * The subject with its fills and nothing else, as large as `fitStrokes` would draw it: one half of a
   * Combination turn (§10).
   */
  alone?: boolean;
};

/** A fill other than the ground's covers at most this share of the canvas: the largest main slot's. */
export const MAX_FILL_SHARE = 0.45;
/** An area this shallow or this small isn't worth a press, and is easily missed. */
const MIN_DEPTH = 3;
const MIN_AREA = 60;
/** How far from its spot a fill looks for a closed area, as a share of the drawing's larger side. */
const SPOT_REACH = 0.12;
/** Free pixels kept around a scattered part. */
const CLEARANCE = 6;
/** A part that would run into another is drawn down to this share of its size. */
const MIN_SHRINK = 0.5;
/** The ground's line and its bumps, in pixels. */
const GROUND_ROOM = 14;
/** What stands on the subject stays this far from the canvas's top, and needs this much room. */
const EDGE = 6;
const MIN_TOP = 24;

type Placed = {
  what: string;
  look: Look;
  strokes: Point[][];
  box: Box;
  brush: BrushSize;
  /** What its outline closes, with the ground's line if it stands on it. */
  closed: Outline;
  /** The areas filled so far. */
  filled: Set<number>;
};
/** The areas between an outline's lines, found on a canvas just large enough: `x`, `y` is its corner. */
export type Outline = Regions & { x: number; y: number; width: number; height: number };
type Tag = Pick<SceneStep, "layer" | "what" | "priority">;

export function composeScene(whole: Recipe, options: ComposeOptions): Scene {
  const { width, height, library, parts = {}, alone = false } = options;
  const recipe = alone ? subjectOnly(whole) : whole;
  const canvas = blankCanvas(width, height);
  const steps: SceneStep[] = [];
  const skipped: SkippedFill[] = [];
  const missing: string[] = [];
  const random = seededRandom(options.seed ?? 1);
  const paper = recipe.background?.colour ?? "White";
  const ground = recipe.background?.ground ?? "none";
  const setting: Setting = {
    ground,
    floats: recipe.floats === true,
    topped:
      recipe.subject !== undefined &&
      [...(recipe.props ?? []), ...(recipe.details ?? [])].some(({ slot }) => slot === "top"),
  };
  const horizon = recipe.background?.horizon ?? "none";

  const line = (tag: Tag, points: Point[], size: BrushSize, colour: ColourName) => {
    steps.push({ ...tag, tool: "brush", colour, size, points });
    drawStroke(canvas, points, size, COLOURS[colour]);
  };
  /** Presses the fill tool if that is safe; else says why not. */
  const fill = (tag: Tag, point: Point, colour: ColourName, lowestTop?: number): string | null => {
    const area = fillArea(canvas, point, COLOURS[colour]);
    if (area === null) return null; // it has that colour already
    const why = whyUnsafe(area, width * height, lowestTop);
    if (why !== null) return why;
    const over = colourAt(canvas, point);
    steps.push({
      ...tag,
      tool: "fill",
      colour,
      points: [point],
      ...(over === null ? {} : { over }),
      ...(lowestTop === undefined ? {} : { lowestTop }),
    });
    paintArea(canvas, area, COLOURS[colour]);
    return null;
  };

  // The ground's line as it will be, for outlines that it closes (a tree's trunk).
  const groundRow = ground === "none" ? null : groundLine(ground, GROUND_LINE, width, height);

  /**
   * Presses the fill tool in each area that a look's fills name. Returns the fills it found no area
   * for, and, with `later`, those that must wait for the ground's line.
   */
  const colourIn = (tag: Tag, placed: Placed, fills: readonly RecipeFill[], later = false) => {
    const { closed, filled } = placed;
    const open: RecipeFill[] = [];
    for (const { region, colour } of fills) {
      const found = findRegions(region, closed, placed.box, filled);
      let waits = found.length === 0 && region !== "rest";
      for (const place of found) {
        const { x, y } = closed.regions[place]!.point;
        const why = fill(tag, { x: x + closed.x, y: y + closed.y }, colour);
        if (why === null) filled.add(place);
        else if (later) waits = true;
        else skipped.push({ what: tag.what, region: nameOf(region), colour, why });
      }
      if (waits) open.push({ region, colour });
    }
    return open;
  };
  const skipOpen = (what: string, fills: readonly RecipeFill[]) => {
    for (const { region, colour } of fills) {
      skipped.push({ what, region: nameOf(region), colour, why: "no closed area there" });
    }
  };

  const drawOutline = (tag: Tag, { strokes, look, brush }: Placed) => {
    for (const points of strokes) line(tag, points, brush, look.line ?? "Black");
  };

  /**
   * The first drawing whose fills all find an area; else the one with the most. Of the drawings that the
   * look names, and of no other: the same word can have a picture of something else.
   */
  const place = (
    word: string,
    own: Look,
    box: Box,
    on: "middle" | "box" | "ground",
    brush: BrushSize,
  ) => {
    const usual = parts[word] ?? {};
    const look: Look = { ...usual, ...own };
    // The usual fills belong to the usual drawings.
    if (own.drawings !== undefined && own.fills === undefined) delete look.fills;
    const all = library(word);
    const choices =
      look.drawings?.flatMap((id) => all.filter((drawing) => drawing.id === id)) ?? all;
    let best: { placed: Placed; id: string; open: number } | null = null;
    for (const { id, strokes: drawn } of choices) {
      const placedIn = placeIn({ strokes: drawn }, box, on !== "middle");
      const strokes =
        on === "ground" && groundRow !== null ? letDown(placedIn, groundRow) : placedIn;
      const around = boxAround(strokes);
      if (around === null) continue;
      const closed = outlineOf(strokes, around, brush, on === "ground" ? groundRow : null);
      const filled = new Set<number>();
      const placed = { what: word, look, strokes, box: around, brush, closed, filled };
      const used = new Set<number>();
      let open = 0;
      for (const { region } of look.fills ?? []) {
        const [found] = findRegions(region, closed, around, used);
        if (found !== undefined) used.add(found);
        else if (region !== "rest") open += 1;
      }
      if (best === null || open < best.open) best = { placed, id, open };
      if (open === 0) break;
    }
    return best;
  };

  // 1. The background's colour: one press on the blank canvas.
  if (paper !== "White") {
    const tag: Tag = { layer: "background", what: "background", priority: 2 };
    const area = fillArea(canvas, { x: 1, y: 1 }, COLOURS[paper]);
    if (area !== null) {
      steps.push({ ...tag, tool: "fill", colour: paper, points: [{ x: 1, y: 1 }], over: "White" });
      paintArea(canvas, area, COLOURS[paper]);
    }
  }

  // 2. The subject, or the first prop in its stead: outline, then fills.
  const props = [...(recipe.props ?? [])];
  let subject: Placed | null = null;
  let subjectOpen: RecipeFill[] = [];
  let drawing: string | null = null;
  const lead = recipe.subject === undefined ? props.shift() : undefined;
  const leadSlot = lead !== undefined && isBoxSlot(lead.slot) ? lead.slot : "main";
  const leadWord = recipe.subject ?? lead?.word;
  if (leadWord !== undefined) {
    const standing = stands(leadSlot, setting);
    const box = alone
      ? marginBox(width, height)
      : slotBox(leadSlot, lead?.scale ?? 1, width, height, setting);
    const own: Look = lead === undefined ? recipe : lead;
    const look: Look = pickLook(own);
    const brush = lead?.pen ?? options.brush;
    const best = place(leadWord, look, box, standing ? "ground" : "middle", brush);
    if (best === null) missing.push(`${leadWord}: no drawing`);
    else {
      subject = best.placed;
      drawing = best.id;
      drawOutline({ layer: "subject", what: leadWord, priority: 0 }, subject);
      const tag: Tag = { layer: "fills", what: leadWord, priority: 1 };
      subjectOpen = colourIn(tag, subject, subject.look.fills ?? [], standing);
    }
  }

  // 3. Context: the ground, then the props on and above it, then the horizon behind them all.
  let priority = 3;
  if (ground !== "none" && groundRow !== null) {
    const tag: Tag = { layer: "context", what: ground, priority };
    drawBand(tag, ground, groundRow);
    // The ground's line closes what the subject left open at its foot.
    if (subject !== null && subjectOpen.length > 0) {
      const late: Tag = { layer: "fills", what: subject.what, priority };
      subjectOpen = colourIn(late, subject, subjectOpen);
    }
  }
  if (subject !== null) skipOpen(subject.what, subjectOpen);
  for (const prop of props) drawPart("context", prop, ++priority);
  if (horizon !== "none") {
    const row = groundLine(horizon, HORIZON_LINE, width, height, true);
    drawBand({ layer: "context", what: horizon, priority: ++priority }, horizon, row);
  }

  // 4. Details.
  for (const detail of recipe.details ?? []) drawPart("details", detail, ++priority);

  return { steps, skipped, missing, drawing, canvas };

  /** A line across the open background, stopping at what stands in front, and a fill below it. */
  function drawBand(tag: Tag, kind: Exclude<Ground, "none">, row: readonly number[]) {
    const style = GROUND_STYLES[kind];
    for (const run of openStretches(row, regionsOf(canvas, COLOURS[paper]))) {
      line(tag, rdpSimplify(run, 1), 4, "Black");
    }
    const top = Math.min(...row);
    for (const region of regionsOf(canvas, COLOURS[paper]).regions) {
      if (region.minY < top - 2 || region.area < MIN_AREA || region.depth < MIN_DEPTH) continue;
      const why = fill(tag, region.point, style.fill, top - 2);
      if (why !== null) skipped.push({ what: kind, region: "ground", colour: style.fill, why });
    }
    if (kind === "road") {
      const y = Math.round((GROUND_LINE + 1) * 0.5 * height);
      for (let i = 0; i < 5; i++) {
        const x = Math.round((i + 0.25) * 0.2 * width);
        line(
          tag,
          [
            { x, y },
            { x: x + Math.round(width * 0.1), y },
          ],
          10,
          "White",
        );
      }
    }
  }

  function drawPart(layer: "context" | "details", part: RecipePart, itsPriority: number) {
    const what = part.word ?? part.primitive;
    const tag: Tag = { layer, what, priority: itsPriority };
    const brush = part.pen ?? options.partBrush;
    if (part.slot === "top" && subject !== null) return drawOnTop(tag, part, subject, brush);
    if (isBoxSlot(part.slot)) {
      let { scale } = part;
      let box = slotBox(part.slot, scale, width, height, setting);
      // One that would run into something is drawn smaller. (Arcs of a rainbow share "main".)
      while (part.slot !== "main" && !isClear(box) && scale > part.scale * MIN_SHRINK) {
        scale *= 0.93;
        box = slotBox(part.slot, scale, width, height, setting);
      }
      return drawIn(tag, part, box, stands(part.slot, setting) ? "ground" : "middle", brush);
    }
    const unit = SLOT_BOXES["sky-left"];
    const size = {
      width: Math.round((unit[2] - unit[0]) * width * part.scale),
      height: Math.round((unit[3] - unit[1]) * height * part.scale),
    };
    if (part.slot === "on-subject") {
      if (subject === null) return void missing.push(`${what}: no subject`);
      const { box } = subject;
      const side = Math.max(box.width, box.height) * part.scale;
      if (part.at !== undefined || (part.count ?? 1) === 1) {
        const at = part.at ?? { x: 0.5, y: 0.5 };
        const x = Math.round(box.x + at.x * box.width - side / 2);
        const y = Math.round(box.y + at.y * box.height - side / 2);
        const whole = { x, y, width: Math.round(side), height: Math.round(side) };
        return drawIn(tag, part, whole, "middle", brush);
      }
      if (part.word !== undefined) size.width = size.height = Math.round(side);
    }
    if (part.primitive !== undefined) {
      const [w, h] = PRIMITIVE_STYLES[part.primitive].size;
      size.width = Math.max(1, Math.round(w * height * part.scale));
      size.height = Math.max(1, Math.round(h * height * part.scale));
    }
    const spots = scatter(part, size);
    if (spots.length < (part.count ?? 1)) {
      missing.push(`${what}: room for ${spots.length} of ${part.count ?? 1}`);
    }
    for (const spot of spots) drawIn(tag, part, { ...spot, ...size }, "middle", brush);
  }

  /** Nothing is drawn in the box yet, the ground's line at its foot aside. */
  function isClear(box: Box): boolean {
    const [red, green, blue] = COLOURS[paper];
    const bottom = Math.min(box.y + box.height, Math.round(GROUND_LINE * height)) - GROUND_ROOM;
    for (let y = Math.max(0, box.y); y < bottom; y++) {
      for (let x = Math.max(0, box.x); x < Math.min(width, box.x + box.width); x++) {
        const at = (y * width + x) * 4;
        const { data } = canvas;
        if (data[at] !== red || data[at + 1] !== green || data[at + 2] !== blue) return false;
      }
    }
    return true;
  }

  /** Stands a part on the subject's highest line at `at.x`, in the room there is above it. */
  function drawOnTop(tag: Tag, part: RecipePart, under: Placed, brush: BrushSize) {
    const middle = Math.round(under.box.x + (part.at?.x ?? 0.5) * under.box.width);
    let top = 0;
    const isInk = (y: number) =>
      [-6, 0, 6].some((dx) => {
        const at = (y * width + Math.max(0, Math.min(width - 1, middle + dx))) * 4;
        return canvas.data[at] === 0 && canvas.data[at + 1] === 0 && canvas.data[at + 2] === 0;
      });
    while (top < height - 1 && !isInk(top)) top += 1;
    const [left, , right] = SLOT_BOXES.top;
    const wide = Math.round((right - left) * width * part.scale);
    const box = { x: middle - Math.round(wide / 2), y: EDGE, width: wide, height: top - EDGE + 3 };
    if (box.height < MIN_TOP) return void missing.push(`${tag.what}: no room on top`);
    drawIn(tag, part, box, "box", brush);
  }

  /** Draws a part in a box: in its middle, or standing on its bottom, which may be the ground. */
  function drawIn(
    tag: Tag,
    part: RecipePart,
    box: Box,
    on: "middle" | "box" | "ground",
    brush: BrushSize,
  ) {
    if (part.primitive !== undefined) {
      const style = PRIMITIVE_STYLES[part.primitive];
      const pen = part.pen ?? style.pen;
      for (const points of drawPrimitive(part.primitive, box))
        line(tag, points, pen, part.line ?? style.line);
      return;
    }
    const best = place(part.word, pickLook(part), box, on, brush);
    if (best === null) return void missing.push(`${part.word}: no drawing`);
    drawOutline(tag, best.placed);
    skipOpen(tag.what, colourIn(tag, best.placed, best.placed.look.fills ?? []));
  }

  /** Free places for a part's copies, well apart: in the open background, on water, on the subject. */
  function scatter(part: RecipePart, size: { width: number; height: number }) {
    const allowed = new Uint8Array(width * height);
    if (part.slot === "on-subject") {
      // The area of its first fill.
      const first = subject?.look.fills?.[0];
      if (subject === null || first === undefined) return [];
      const { closed, box } = subject;
      const [area] = findRegions(first.region, closed, box, new Set());
      const colour = COLOURS[first.colour];
      closed.at.forEach((region, i) => {
        if (region !== area) return;
        const x = (i % closed.width) + closed.x;
        const at = (Math.floor(i / closed.width) + closed.y) * width + x;
        if (x < 0 || x >= width) return;
        if (colour.every((value, channel) => canvas.data[at * 4 + channel] === value))
          allowed[at] = 1;
      });
    } else if (part.primitive === "waves") {
      const { at } = regionsOf(canvas, COLOURS[GROUND_STYLES.water.fill]);
      at.forEach((region, i) => (allowed[i] = region === -1 ? 0 : 1));
    } else {
      const { at, regions } = regionsOf(canvas, COLOURS[paper]);
      at.forEach((region, i) => (allowed[i] = region !== -1 && regions[region]!.open ? 1 : 0));
    }
    // sums[y][x]: allowed pixels above and left, for counting any box in four steps.
    const row = width + 1;
    const sums = new Int32Array(row * (height + 1));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        sums[(y + 1) * row + x + 1] =
          allowed[y * width + x]! +
          sums[y * row + x + 1]! +
          sums[(y + 1) * row + x]! -
          sums[y * row + x]!;
      }
    }
    const [w, h] = [size.width + 2 * CLEARANCE, size.height + 2 * CLEARANCE];
    const isFree = (x: number, y: number) =>
      sums[(y + h) * row + x + w]! -
        sums[y * row + x + w]! -
        sums[(y + h) * row + x]! +
        sums[y * row + x]! ===
      w * h;
    const spots: { x: number; y: number }[] = [];
    if (w >= width || h >= height) return spots;
    for (let copy = 0; copy < (part.count ?? 1); copy++) {
      let best: { x: number; y: number; apart: number } | null = null;
      for (let attempt = 0; attempt < 400; attempt++) {
        const x = Math.floor(random() * (width - w));
        const y = Math.floor(random() * (height - h));
        if (!isFree(x, y)) continue;
        const spot = { x: x + CLEARANCE, y: y + CLEARANCE };
        const apart = Math.min(
          width,
          ...spots.map((other) => Math.hypot(other.x - spot.x, other.y - spot.y)),
        );
        const touches = spots.some(
          (other) => Math.abs(other.x - spot.x) < w && Math.abs(other.y - spot.y) < h,
        );
        if (!touches && (best === null || apart > best.apart)) best = { ...spot, apart };
      }
      if (best === null) break;
      spots.push({ x: best.x, y: best.y });
    }
    return spots;
  }
}

/** The recipe's subject with its colours, without anything around it. */
function subjectOnly({ word, subject, ...recipe }: Recipe): Recipe {
  return { word, ...(subject === undefined ? {} : { subject }), ...pickLook(recipe) };
}

/** Where `fitStrokes` puts a drawing on its own. */
function marginBox(width: number, height: number): Box {
  const [x, y] = [
    Math.round(width * DEFAULT_MARGIN_RATIO),
    Math.round(height * DEFAULT_MARGIN_RATIO),
  ];
  return { x, y, width: width - 2 * x, height: height - 2 * y };
}

/** The palette's name for a pixel's colour; null if it is none of them. */
function colourAt({ width, data }: GameCanvas, { x, y }: Point): ColourName | null {
  const at = (y * width + x) * 4;
  return (
    COLOUR_NAMES.find((name) => COLOURS[name].every((value, i) => data[at + i] === value)) ?? null
  );
}

/**
 * Whether a scene's fill may be pressed on this canvas, as it is now: the page's own, right before the
 * press (§5). The composer has tried it on its copy, but a line may have gone differently since, a part
 * may have been left out, or the user may have drawn something.
 */
export function mayFill(canvas: Raster, step: SceneStep): boolean {
  const [point] = step.points;
  if (point === undefined) return false;
  const area = fillArea(canvas, point, COLOURS[step.colour]);
  if (area === null) return false; // nothing to do: it has that colour already
  const pixels = canvas.width * canvas.height;
  // The background's colour: only on a blank canvas.
  if (step.layer === "background") return area.area === pixels && isOn(canvas, point, "White");
  // Not a line that is there instead: it would be coloured itself. White where something was left out.
  if (!isOn(canvas, point, "White") && !(step.over && isOn(canvas, point, step.over))) return false;
  return whyUnsafe(area, pixels, step.lowestTop) === null;
}

/** Whether a pixel has this colour, as nearly as the fill tool itself looks at it. */
function isOn({ width, data }: Raster, { x, y }: Point, colour: ColourName): boolean {
  const at = (y * width + x) * 4;
  return COLOURS[colour].every(
    (value, i) => Math.abs((data[at + i] ?? -99) - value) <= FILL_TOLERANCE,
  );
}

/** Why a fill mustn't be pressed; null if it is safe. `lowestTop`: the ground's rule (§5). */
export function whyUnsafe(
  area: { area: number; touchesEdge: boolean; minY: number },
  pixels: number,
  lowestTop?: number,
): string | null {
  if (lowestTop !== undefined)
    return area.minY < lowestTop ? "it would run up past its line" : null;
  if (area.touchesEdge) return "it would reach the canvas's edge";
  const share = area.area / pixels;
  return share > MAX_FILL_SHARE ? `it would cover ${Math.round(share * 100)}% of the canvas` : null;
}

/** The areas an outline closes, with the ground's line if it stands on it. */
export function outlineOf(
  strokes: readonly (readonly Point[])[],
  box: Box,
  brush: BrushSize,
  groundRow: readonly number[] | null,
): Outline {
  const [x, y] = [box.x - brush, box.y - brush];
  const own = blankCanvas(box.width + 2 * brush, box.height + 2 * brush);
  const here = (points: readonly Point[]) => points.map((p) => ({ x: p.x - x, y: p.y - y }));
  for (const points of strokes) drawStroke(own, here(points), brush, COLOURS.Black);
  if (groundRow !== null) {
    const row = Array.from(
      { length: own.width },
      (_, column) => (groundRow[x + column] ?? -Infinity) - y,
    );
    for (const run of openStretches(row, regionsOf(own, COLOURS.White))) {
      drawStroke(own, run, 4, COLOURS.Black);
    }
  }
  return { ...regionsOf(own, COLOURS.White), x, y, width: own.width, height: own.height };
}

/**
 * The stretches of the ground's line (its height for each column) that run through open space. It
 * never crosses an area that an outline closes by itself: a hull in the water stays one area.
 */
function openStretches(row: readonly number[], { regions, at }: Regions): Point[][] {
  const stretches: Point[][] = [];
  let last: Point[] | null = null;
  row.forEach((y, x) => {
    const place = y < 0 ? undefined : at[y * row.length + x];
    if (place === undefined || !regions[place]?.open) last = null;
    else if (last === null) stretches.push((last = [{ x, y }]));
    else last.push({ x, y });
  });
  return stretches;
}

/** The places of the areas that a fill can name, largest first: closed, and worth a press. */
export function closedAreas({ regions }: Regions): number[] {
  return regions.flatMap(({ open, depth, area }, place) =>
    !open && depth >= MIN_DEPTH && area >= MIN_AREA ? [place] : [],
  );
}

/** The places of the areas that a fill names; none if there is no such closed area. */
function findRegions(
  region: RegionName,
  { regions, at, ...own }: Outline,
  box: Box,
  used: ReadonlySet<number>,
): number[] {
  const places = closedAreas({ regions, at });
  if (region === "rest") return places.filter((place) => !used.has(place));
  if (typeof region === "string") return places.slice(...RANKS[region]);
  const x = Math.round(box.x + region.x * (box.width - 1)) - own.x;
  const y = Math.round(box.y + region.y * (box.height - 1)) - own.y;
  const reach = Math.ceil(Math.max(box.width, box.height) * SPOT_REACH);
  let nearest: { place: number; distance: number } | null = null;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const distance = Math.hypot(dx, dy);
      if (distance > reach || (nearest !== null && distance >= nearest.distance)) continue;
      if (x + dx < 0 || x + dx >= own.width) continue;
      const place = at[(y + dy) * own.width + x + dx];
      if (place === undefined || !places.includes(place)) continue;
      nearest = { place, distance };
    }
  }
  return nearest === null ? [] : [nearest.place];
}

const RANKS = { largest: [0, 1], "2nd": [1, 2], "3rd": [2, 3] } as const;

function nameOf(region: RegionName): string {
  return typeof region === "string" ? region : `at ${region.x}, ${region.y}`;
}

function pickLook({ drawings, fills, line }: Look): Look {
  return {
    ...(drawings === undefined ? {} : { drawings }),
    ...(fills === undefined ? {} : { fills }),
    ...(line === undefined ? {} : { line }),
  };
}

function isBoxSlot(slot: RecipePart["slot"]): slot is keyof typeof SLOT_BOXES {
  return Object.hasOwn(SLOT_BOXES, slot);
}
