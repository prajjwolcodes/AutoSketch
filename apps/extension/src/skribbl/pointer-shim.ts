// The main-world pointer-capture shim (docs/specs/02-skribbl-integration.md §4, T4.3).
//
// The game calls `canvas.setPointerCapture(e.pointerId)` in its pointerdown handler and
// `releasePointerCapture` in its pointerup handler. For a synthetic pointer the browser throws
// NotFoundError (no active pointer has that id), which aborts the game's handler before it draws
// (seen live 2026-12-21). The shim swallows those errors for our reserved ids only. Every other id
// goes to the browser's method unchanged, errors included, so real input behaves exactly as it does
// without the extension.

/** Synthetic pointer ids from here up are ours (spec 02 §4). */
export const RESERVED_POINTER_IDS_FROM = 9000;
/** The id our synthetic pointer events use (the driver's strokes and the color swatch). */
export const SYNTHETIC_POINTER_ID = 9001;

/** Marks our wrappers, so a second copy of this script (an extension update) doesn't wrap twice. */
const SHIM_MARK = Symbol.for("autosketch.pointer-capture-shim");

/**
 * Wraps `setPointerCapture` and `releasePointerCapture` on `proto`. Returns false, changing
 * nothing, if they are already wrapped. `proto` is a parameter for the tests.
 */
export function installPointerCaptureShim(proto: Element = Element.prototype): boolean {
  if (SHIM_MARK in proto.setPointerCapture) return false;
  for (const method of ["setPointerCapture", "releasePointerCapture"] as const) {
    const original = proto[method];
    // The arguments go on exactly as given, so a call that isn't ours (no argument, a string, an id
    // below 9000) throws or succeeds just as the browser's own method would.
    const shim = function (this: Element, ...args: Parameters<Element[typeof method]>): void {
      const [pointerId] = args;
      if (!(typeof pointerId === "number" && pointerId >= RESERVED_POINTER_IDS_FROM)) {
        return original.apply(this, args);
      }
      try {
        original.apply(this, args);
      } catch {
        // Our synthetic pointer: the browser has no such pointer to capture or release.
      }
    };
    Object.defineProperty(shim, SHIM_MARK, { value: true });
    proto[method] = shim;
  }
  return true;
}
