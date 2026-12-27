// Selecting brush, black and a size before drawing (docs/specs/02-skribbl-integration.md §6, T4.4),
// the colours, sizes and fills of a rich drawing (§6b, spec 11 §10), and clearing the canvas for "Draw
// another" (§6a, T9.2). Each control gets the one synthetic event the game listens for; never its
// hotkeys, which users can rebind.
import { COLOURS, type BrushSize, type ColourName, type SceneStep } from "@autosketch/shared";
import { SYNTHETIC_POINTER_ID } from "../skribbl/pointer-shim";
import {
  ACTION_INDEX,
  BLACK,
  BRUSH_SIZES,
  SELECTORS,
  TOOL_INDEX,
  TOOLBAR_EVENTS,
} from "../skribbl/selectors";

export type ToolbarControl = "brush" | "black" | "size" | "fill" | "colour";

/** Some toolbar controls aren't in the page; nothing was selected. */
export class ToolbarMissingError extends Error {
  readonly missing: ToolbarControl[];
  constructor(missing: ToolbarControl[]) {
    super(`skribbl.io toolbar: no ${missing.join(", ")} control`);
    this.name = "ToolbarMissingError";
    this.missing = missing;
  }
}

/**
 * Selects the brush, the black swatch (found by its computed color, not its position) and the
 * `size` preset, in that order. If any of them is missing, throws `ToolbarMissingError` before
 * dispatching anything.
 */
export function selectToolbar(size: BrushSize, doc: Document = document): void {
  const brush = toolControl("brush", doc);
  const black = swatch(BLACK, doc);
  const preset = sizeControl(size, doc);
  const missing: ToolbarControl[] = [];
  if (brush === undefined) missing.push("brush");
  if (black === undefined) missing.push("black");
  if (preset === undefined) missing.push("size");
  if (brush === undefined || black === undefined || preset === undefined) {
    throw new ToolbarMissingError(missing);
  }
  dispatch(brush, TOOLBAR_EVENTS.tool);
  dispatch(black, TOOLBAR_EVENTS.color);
  dispatch(preset, TOOLBAR_EVENTS.size);
}

/**
 * The toolbar during a rich drawing: chooses only what isn't chosen yet. `selectToolbar` comes first,
 * with the same `size`, and between two calls the brush is always the tool: if you press on the canvas
 * yourself, you never fill it.
 */
export type SceneToolbar = {
  /** Chooses the colour and the size of a brush stroke. */
  brush(colour: ColourName, size: BrushSize): void;
  /** Calls `press` with the fill tool and the colour chosen, then chooses the brush again. */
  fill(colour: ColourName, press: () => void): void;
  /** Brush, black and `size` again. Controls that are gone by now are left alone. */
  restore(): void;
};

export function createSceneToolbar(size: BrushSize, doc: Document = document): SceneToolbar {
  let colour: ColourName = "Black";
  let current: BrushSize = size;
  const choose = (next: ColourName) => {
    if (next === colour) return;
    dispatch(required("colour", swatch(rgbText(next), doc)), TOOLBAR_EVENTS.color);
    colour = next;
  };
  return {
    brush(next, nextSize) {
      choose(next);
      if (nextSize === current) return;
      dispatch(required("size", sizeControl(nextSize, doc)), TOOLBAR_EVENTS.size);
      current = nextSize;
    },
    fill(next, press) {
      const brush = required("brush", toolControl("brush", doc));
      const fill = required("fill", toolControl("fill", doc));
      choose(next);
      dispatch(fill, TOOLBAR_EVENTS.tool);
      try {
        press();
      } finally {
        dispatch(brush, TOOLBAR_EVENTS.tool);
      }
    },
    restore() {
      try {
        selectToolbar(size, doc);
      } catch (error) {
        if (!(error instanceof ToolbarMissingError)) throw error;
      }
    },
  };
}

/** Whether the page's toolbar has every colour, size and tool that these steps need. */
export function hasSceneControls(steps: readonly SceneStep[], doc: Document = document): boolean {
  const tools = new Set(steps.map(({ tool }) => tool).concat("brush"));
  const colours = new Set(steps.map(({ colour }) => colour).concat("Black"));
  const sizes = new Set(steps.flatMap(({ size }) => size ?? []));
  return [
    ...[...tools].map((tool) => toolControl(tool, doc)),
    ...[...colours].map((colour) => swatch(rgbText(colour), doc)),
    ...[...sizes].map((size) => sizeControl(size, doc)),
  ].every((control) => control !== undefined);
}

function required(control: ToolbarControl, element: HTMLElement | undefined): HTMLElement {
  if (element === undefined) throw new ToolbarMissingError([control]);
  return element;
}

function toolControl(tool: keyof typeof TOOL_INDEX, doc: Document): HTMLElement | undefined {
  return doc.querySelectorAll<HTMLElement>(SELECTORS.tools)[TOOL_INDEX[tool]];
}

function sizeControl(size: BrushSize, doc: Document): HTMLElement | undefined {
  return doc.querySelectorAll<HTMLElement>(SELECTORS.sizes)[BRUSH_SIZES.indexOf(size)];
}

/** The swatch with this computed background colour, wherever it is (spec 02 §6). */
function swatch(rgb: string, doc: Document): HTMLElement | undefined {
  return Array.from(doc.querySelectorAll<HTMLElement>(SELECTORS.colors)).find(
    (element) => getComputedStyle(element).backgroundColor === rgb,
  );
}

const rgbText = (name: ColourName) => `rgb(${COLOURS[name].join(", ")})`;

/** Whether the page has the game's Clear control. */
export function canClearCanvas(doc: Document = document): boolean {
  return clearControl(doc) !== undefined;
}

/**
 * Presses the game's own Clear control: the canvas goes blank at once, for every player (spec 02
 * §6a). Release our pointer first; a stroke under way would go on over the blank canvas. False if
 * the page has no such control: nothing was pressed.
 */
export function clearCanvas(doc: Document = document): boolean {
  const clear = clearControl(doc);
  if (clear === undefined) return false;
  dispatch(clear, TOOLBAR_EVENTS.action);
  return true;
}

function clearControl(doc: Document): HTMLElement | undefined {
  return doc.querySelectorAll<HTMLElement>(SELECTORS.actions)[ACTION_INDEX.clear];
}

/** A primary-button click, or a primary pointerdown from our synthetic pointer (spec 02 §6). */
function dispatch(element: HTMLElement, type: "click" | "pointerdown"): void {
  const init = { bubbles: true, cancelable: true, composed: true, button: 0 };
  element.dispatchEvent(
    type === "click"
      ? new MouseEvent(type, init)
      : new PointerEvent(type, {
          ...init,
          buttons: 1,
          pointerId: SYNTHETIC_POINTER_ID,
          pointerType: "mouse",
          isPrimary: true,
        }),
  );
}
