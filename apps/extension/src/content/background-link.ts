// How the content script talks to the background (T6.1). After the extension is reloaded or
// updated, the copy of the content script already in the page is orphaned: its
// `runtime.sendMessage` throws "Extension context invalidated" synchronously, which would land in
// skribbl.io's console. Reading `ctx.isInvalid` first notices it, and WXT then runs
// `ctx.onInvalidated`, which stops the controller.
import type { DrawAnotherMessage, ExtensionMessage, MessageResponse } from "@autosketch/shared";
import { browser } from "wxt/browser";
import { sendMessage } from "../messaging";
import type { ControllerOptions } from "./controller";

/** The part of WXT's `ContentScriptContext` used here. */
export type ContextLike = { readonly isInvalid: boolean };

/** GET_DRAWING's answer once the extension has been reloaded under this page. */
export const ORPHANED_ERROR =
  "AutoSketch was updated or reloaded: reload skribbl.io to use it again";

export function createBackgroundLink(
  ctx: ContextLike,
  send: <M extends ExtensionMessage>(message: M) => Promise<MessageResponse<M>> = sendMessage,
): Pick<ControllerOptions, "getDrawing" | "resolveWords" | "reportStatus" | "onDrawAnother"> {
  return {
    // async: a synchronous throw from `send` becomes a rejection, which the controller turns
    // into an error status.
    async getDrawing(word, options) {
      if (ctx.isInvalid) return { error: ORPHANED_ERROR };
      return send({ type: "GET_DRAWING", word, ...options });
    },
    // The same for the word choice: an orphaned copy marks nothing (spec 07 §5).
    async resolveWords(words) {
      if (ctx.isInvalid) return { error: ORPHANED_ERROR };
      return send({ type: "RESOLVE_WORDS", words });
    },
    reportStatus(status) {
      if (ctx.isInvalid) return;
      try {
        // The background may be restarting; the next status will get through.
        send({ type: "STATUS", status }).catch(() => {});
      } catch {
        // Invalidated between the check and the call: nothing to report to any more.
      }
    },
    // The background sends it only to the tab the shortcut was pressed in (spec 01).
    onDrawAnother(listener) {
      if (ctx.isInvalid) return () => {};
      const onMessage = (message: unknown): void => {
        if (isDrawAnother(message)) listener();
      };
      browser.runtime.onMessage.addListener(onMessage);
      return () => {
        try {
          browser.runtime.onMessage.removeListener(onMessage);
        } catch {
          // An orphaned copy has no `runtime` any more, and gets no messages either.
        }
      };
    },
  };
}

function isDrawAnother(message: unknown): message is DrawAnotherMessage {
  return (
    typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === ("DRAW_ANOTHER" satisfies DrawAnotherMessage["type"])
  );
}
