// The keyboard command's shortcut, as the popup and the welcome page show it (spec 05 §2, §4).
import { afterEach, describe, expect, it, vi } from "vitest";
import { readShortcut, shortcutLabel } from "../src/shortcut";
import { stubCommands } from "./fixtures/browser-stubs";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readShortcut", () => {
  it("gives the toggle-bot command's keys", async () => {
    stubCommands([
      { name: "_execute_action", shortcut: "Ctrl+Shift+Y" },
      { name: "toggle-bot", shortcut: "Alt+Shift+D", description: "Turn AutoSketch on or off" },
    ]);
    expect(await readShortcut()).toBe("Alt+Shift+D");
  });

  it("gives '' when the user removed the keys, or the command is missing", async () => {
    stubCommands([{ name: "toggle-bot", shortcut: "" }]);
    expect(await readShortcut()).toBe("");
    stubCommands([{ name: "toggle-bot" }]);
    expect(await readShortcut()).toBe("");
    stubCommands([{ name: "other", shortcut: "Alt+X" }]);
    expect(await readShortcut()).toBe("");
  });
});

describe("shortcutLabel", () => {
  it("shows the keys, or 'not set'", () => {
    expect(shortcutLabel("Alt+Shift+D")).toBe("Alt+Shift+D");
    expect(shortcutLabel("")).toBe("not set");
  });
});
