// The content script (docs/specs/01-architecture.md, spec 05 §1): runs the state machine in
// src/content/controller.ts on skribbl.io. While the switch is OFF it only listens for settings
// changes: no observers, no events on the page, no messages.
import { defineContentScript } from "wxt/utils/define-content-script";
import { createBackgroundLink } from "../content/background-link";
import { createController } from "../content/controller";
import { readSettings, watchSettings } from "../settings";
import { SKRIBBL_MATCHES } from "../skribbl/selectors";

export default defineContentScript({
  matches: [...SKRIBBL_MATCHES],
  runAt: "document_idle",
  // WXT announces each start to older copies of this script. By default it also does that with
  // window.postMessage, which skribbl.io's own "message" listeners would get even while the switch
  // is OFF. This keeps only WXT's custom DOM event, which only WXT listens for (T6.1).
  noScriptStartedPostMessage: true,
  main(ctx) {
    // T6.1: nothing in here may throw into the page (PRD NFR2).
    try {
      const controller = createController({
        ...createBackgroundLink(ctx),
        readSettings,
        watchSettings,
      });
      // Extension reloaded or updated: this copy must stop touching the page. Deferred, so a stop
      // noticed inside one of the controller's callbacks runs once that callback has finished.
      ctx.onInvalidated(() => queueMicrotask(() => controller.stop()));
      // A failed settings read leaves the switch OFF: nothing runs on the page.
      controller.start().catch(() => {});
    } catch {
      // Do nothing on the page rather than break it.
    }
  },
});
