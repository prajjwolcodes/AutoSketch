// Background service worker (docs/specs/01-architecture.md): fetches drawings for the content
// script (the API's host permission exempts it from CORS) and keeps the latest status.
import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { resolveApiBase } from "../api-base";
import { createDrawingSource } from "../background/drawings";
import { createMessageHandler } from "../background/handler";
import { createStatusStore } from "../background/status";

export default defineBackground(() => {
  const session = browser.storage.session;
  const handle = createMessageHandler({
    drawings: createDrawingSource({ base: resolveApiBase(import.meta.env.WXT_API_BASE), session }),
    status: createStatusStore(session),
  });
  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const reply = handle(message);
    if (reply === undefined) return false; // not ours
    // sendResponse + `true` rather than returning the promise: WXT's fake browser and Chrome
    // both support this (docs/TASKS.md, T0.2 notes).
    void reply.then(sendResponse);
    return true;
  });
});
