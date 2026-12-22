// Selecting brush, black and a size before drawing (docs/specs/02-skribbl-integration.md §6, T4.4).
// Each control gets the one synthetic event the game listens for; never its hotkeys, which users
// can rebind.
import type { BrushSize } from "@autosketch/shared";
import { SYNTHETIC_POINTER_ID } from "../skribbl/pointer-shim";
import { BLACK, BRUSH_SIZES, SELECTORS, TOOL_INDEX, TOOLBAR_EVENTS } from "../skribbl/selectors";

export type ToolbarControl = "brush" | "black" | "size";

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
  const brush = doc.querySelectorAll<HTMLElement>(SELECTORS.tools)[TOOL_INDEX.brush];
  const black = Array.from(doc.querySelectorAll<HTMLElement>(SELECTORS.colors)).find(
    (swatch) => getComputedStyle(swatch).backgroundColor === BLACK,
  );
  const preset = doc.querySelectorAll<HTMLElement>(SELECTORS.sizes)[BRUSH_SIZES.indexOf(size)];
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
