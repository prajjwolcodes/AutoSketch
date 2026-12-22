// The content script (docs/specs/01-architecture.md, spec 05 §1): runs the state machine in
// src/content/controller.ts on skribbl.io. While the switch is OFF it only listens for settings
// changes: no observers, no events on the page, no messages.
import { defineContentScript } from "wxt/utils/define-content-script";
import { createController } from "../content/controller";
import { sendMessage } from "../messaging";
import { readSettings, watchSettings } from "../settings";
import { SKRIBBL_MATCHES } from "../skribbl/selectors";

export default defineContentScript({
  matches: [...SKRIBBL_MATCHES],
  runAt: "document_idle",
  main(ctx) {
    const controller = createController({
      getDrawing: (word) => sendMessage({ type: "GET_DRAWING", word }),
      reportStatus(status) {
        // The background may be restarting; the next status will get through.
        sendMessage({ type: "STATUS", status }).catch(() => {});
      },
      readSettings,
      watchSettings,
    });
    // Extension reloaded or updated: this copy must stop touching the page.
    ctx.onInvalidated(() => controller.stop());
    void controller.start();
  },
});
