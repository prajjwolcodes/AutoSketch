// T6.1: the content script's entrypoint with WXT's real ContentScriptContext on the fake browser.
// After the extension is reloaded under the page, the copy in the page stops at its next message
// instead of throwing "Extension context invalidated" into skribbl.io's console.
import { DEFAULT_SETTINGS } from "@autosketch/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContentScriptContext } from "wxt/utils/content-script-context";
import { fakeBrowser } from "wxt/testing/fake-browser";
import skribbl from "../src/entrypoints/skribbl.content";
import { writeSettings } from "../src/settings";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

let game: FakeGame;
let messages: unknown[];

beforeEach(() => {
  fakeBrowser.reset();
  game = createFakeGame();
  messages = [];
  fakeBrowser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    messages.push(message);
    sendResponse(undefined);
    return true;
  });
});

afterEach(() => {
  game.dispose();
  vi.restoreAllMocks();
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function run(): ContentScriptContext {
  const ctx = new ContentScriptContext("skribbl", skribbl);
  void skribbl.main(ctx);
  return ctx;
}

describe("skribbl.content.ts main()", () => {
  it("switched ON: reports idle", async () => {
    await writeSettings({ enabled: true });
    run();
    await flush();
    expect(messages).toEqual([{ type: "STATUS", status: { kind: "idle" } }]);
  });

  it("does nothing while OFF: no messages", async () => {
    run();
    await flush();
    expect(messages).toEqual([]);
  });

  it("after the extension is reloaded, the next message stops it instead of throwing", async () => {
    await writeSettings({ enabled: true });
    const ctx = run();
    await flush();
    messages = [];
    const send = vi.spyOn(fakeBrowser.runtime, "sendMessage");
    // What an orphaned content script sees: no runtime id, and sendMessage throwing at once.
    vi.spyOn(fakeBrowser.runtime, "id", "get").mockReturnValue(undefined as unknown as string);
    send.mockImplementation(() => {
      throw new Error("Extension context invalidated.");
    });

    game.startMyTurn("cat", 80); // the controller would report "fetching"
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(ctx.isValid).toBe(false);
    expect(send).not.toHaveBeenCalled();

    // Stopped: no observers or listeners act any more.
    game.endTurn();
    game.startMyTurn("dog", 80);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(send).not.toHaveBeenCalled();
    expect(game.getEvents().filter((e) => !e.isTrusted)).toEqual([]);
  });

  it("noticed while switching ON: the stop runs after the switch-on, so nothing is left running", async () => {
    const ctx = run();
    await flush();
    vi.spyOn(fakeBrowser.runtime, "id", "get").mockReturnValue(undefined as unknown as string);
    const listener: string[] = [];
    vi.spyOn(document, "addEventListener").mockImplementation(function (
      this: Document,
      type: string,
    ) {
      if (type === "pointerdown") listener.push("added");
    } as typeof document.addEventListener);
    vi.spyOn(document, "removeEventListener").mockImplementation(function (
      this: Document,
      type: string,
    ) {
      if (type === "pointerdown") listener.push("removed");
    } as typeof document.removeEventListener);
    await writeSettings({ enabled: true }); // switchOn reports idle, which notices the reload
    await flush();
    expect(ctx.isValid).toBe(false);
    // Stopping inside switchOn would remove the listener before switchOn adds it, leaving it.
    expect(listener).toEqual(["added", "removed"]);
  });

  it("a failed settings read leaves it OFF, without an unhandled rejection", async () => {
    vi.spyOn(fakeBrowser.storage.sync, "get").mockRejectedValue(new Error("storage broke"));
    run();
    await flush();
    expect(messages).toEqual([]);
    expect(DEFAULT_SETTINGS.enabled).toBe(false);
  });
});
