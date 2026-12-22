// Main-world content script (docs/specs/01-architecture.md, spec 05 §1): installs the
// pointer-capture shim in the page's own JavaScript world before skribbl.io's script runs.
//
// It doesn't follow the switch: content scripts are fixed in the manifest. That's harmless.
// While OFF the extension sends no synthetic pointers, and for every other pointer id the shim
// calls the browser's method unchanged. So it changes nothing on the page, dispatches no events
// and makes no requests.
import { defineContentScript } from "wxt/utils/define-content-script";
import { installPointerCaptureShim } from "../skribbl/pointer-shim";
import { SKRIBBL_MATCHES } from "../skribbl/selectors";

export default defineContentScript({
  matches: [...SKRIBBL_MATCHES],
  world: "MAIN",
  runAt: "document_start",
  main() {
    // T6.1: this runs in the page's own world, so an error here would be the page's. If the shim
    // can't be installed, the page is left as it is (the bot's strokes then don't draw).
    try {
      installPointerCaptureShim();
    } catch {
      // Left as it is, see above.
    }
  },
});
