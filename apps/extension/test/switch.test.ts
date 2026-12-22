// The switch on the toolbar and the keyboard command (docs/specs/05-extension-ui.md §3, T5.3).
import { DEFAULT_SETTINGS } from "@autosketch/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import {
  BADGE_ON_COLOR,
  iconPaths,
  showSwitch,
  toggleSwitch,
  type ActionArea,
} from "../src/background/switch";
import { readSettings, writeSettings } from "../src/settings";

function fakeAction(): ActionArea & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  return {
    calls,
    setBadgeText: vi.fn(async (details) => void calls.push(["text", details])),
    setBadgeBackgroundColor: vi.fn(async (details) => void calls.push(["color", details])),
    setIcon: vi.fn(async (details) => void calls.push(["icon", details])),
  };
}

describe("iconPaths", () => {
  it("green icons for ON, grey for OFF, at 16/32/48/128 px, relative to the extension root", () => {
    expect(iconPaths(true)).toEqual({
      16: "icon/16.png",
      32: "icon/32.png",
      48: "icon/48.png",
      128: "icon/128.png",
    });
    expect(iconPaths(false)).toEqual({
      16: "icon-off/16.png",
      32: "icon-off/32.png",
      48: "icon-off/48.png",
      128: "icon-off/128.png",
    });
  });
});

describe("showSwitch", () => {
  it("ON: badge 'ON' in green #22c55e, green icon", async () => {
    const action = fakeAction();
    await showSwitch(action, true);
    expect(BADGE_ON_COLOR).toBe("#22c55e");
    expect(action.calls).toEqual([
      ["text", { text: "ON" }],
      ["color", { color: "#22c55e" }],
      ["icon", { path: iconPaths(true) }],
    ]);
  });

  it("OFF: no badge text, grey icon", async () => {
    const action = fakeAction();
    await showSwitch(action, false);
    expect(action.setBadgeText).toHaveBeenCalledWith({ text: "" });
    expect(action.setIcon).toHaveBeenCalledWith({ path: iconPaths(false) });
  });

  it("drops a rejected call", async () => {
    const action = fakeAction();
    vi.mocked(action.setIcon).mockRejectedValueOnce(new Error("worker closing"));
    await expect(showSwitch(action, true)).resolves.toBeUndefined();
  });

  it("drops a call that throws before it returns a promise", async () => {
    const action = fakeAction();
    vi.mocked(action.setBadgeText).mockImplementationOnce(() => {
      throw new Error("not available");
    });
    await expect(showSwitch(action, true)).resolves.toBeUndefined();
  });
});

describe("toggleSwitch", () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it("flips settings.enabled in storage and keeps the other settings", async () => {
    await writeSettings({ speed: "natural" });
    const settings = { read: readSettings, write: writeSettings };
    expect(await toggleSwitch(settings)).toEqual({
      ...DEFAULT_SETTINGS,
      speed: "natural",
      enabled: true,
    });
    expect((await readSettings()).enabled).toBe(true);
    expect((await toggleSwitch(settings)).enabled).toBe(false);
    expect(await readSettings()).toEqual({ ...DEFAULT_SETTINGS, speed: "natural" });
  });
});
