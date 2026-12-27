// Background service worker (docs/specs/01-architecture.md, spec 05): fetches drawings for the
// content script, and which offered words are drawable (spec 07 §5; the API's host permission
// exempts these fetches from CORS), keeps the latest status, shows the switch on the toolbar,
// handles the keyboard commands and opens the welcome page on install.
import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { resolveApiBase } from "../api-base";
import { describeError } from "../contain";
import { ANOTHER_COMMAND, sendDrawAnother } from "../background/another";
import { createDataVersion } from "../background/data-version";
import { createDrawingSource } from "../background/drawings";
import { createMessageHandler } from "../background/handler";
import { createMissedWordsStore } from "../background/missed";
import { createWordResolver } from "../background/resolve";
import { createStatusStore } from "../background/status";
import { showSwitch, TOGGLE_COMMAND, toggleSwitch } from "../background/switch";
import { readSettings, watchSettings, writeSettings } from "../settings";

/** The welcome page (spec 05 §4), WXT's unlisted page `entrypoints/welcome/`. */
export const WELCOME_PATH = "/welcome.html";

/** The status when the keyboard command couldn't flip the switch (T6.1). */
export const toggleFailed = (error: unknown) =>
  `AutoSketch couldn't switch on or off: ${describeError(error)}`;

// Listeners are added synchronously when the worker starts, so their events can wake it (MV3).
// T6.1: every listener and promise here ends in a reply, a status or nothing; none rejects
// unhandled. The handler's promise never rejects (handler.ts).
export default defineBackground(() => {
  const session = browser.storage.session;
  const status = createStatusStore(session);
  const base = resolveApiBase(import.meta.env.WXT_API_BASE);
  const version = createDataVersion({ base });
  const drawings = createDrawingSource({ base, session, version });
  const known = (word: string) => drawings.known(word);
  const words = createWordResolver({ base, session, version, known });
  const missed = createMissedWordsStore({ local: browser.storage.local });
  const handle = createMessageHandler({ drawings, words, status, missed });
  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const reply = handle(message);
    if (reply === undefined) return false; // not ours
    // sendResponse + `true` rather than returning the promise: WXT's fake browser and Chrome
    // both support this (docs/TASKS.md, T0.2 notes).
    void reply.then(sendResponse);
    return true;
  });

  // Badge and icon follow the switch (T5.3). The worker starts often, so it sets them each time.
  let changed = false;
  watchSettings((settings) => {
    changed = true;
    void showSwitch(browser.action, settings.enabled);
    // With no skribbl.io tab open, no content script reports it: the popup still shows "off".
    if (!settings.enabled) void status.set({ kind: "off" });
  });
  readSettings().then(
    (settings) => {
      if (!changed) void showSwitch(browser.action, settings.enabled);
    },
    () => {}, // the default (grey, no badge) stays; the next change sets them
  );
  browser.commands.onCommand.addListener((command, tab) => {
    if (command === ANOTHER_COMMAND) void sendDrawAnother(browser.tabs, tab);
    if (command !== TOGGLE_COMMAND) return;
    toggleSwitch({ read: readSettings, write: writeSettings }).catch((error: unknown) =>
      status.set({ kind: "error", message: toggleFailed(error) }),
    );
  });

  // First install only, not updates (T5.5). The switch stays at its default, OFF.
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason !== "install") return;
    browser.tabs.create({ url: browser.runtime.getURL(WELCOME_PATH) }).catch(() => {}); // a nicety
  });
});
