// T5.1: settings in chrome.storage.sync with defaults and change listeners (spec 01), on WXT's
// fake browser.
import { DEFAULT_SETTINGS, type Settings } from "@autosketch/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { readSettings, SETTINGS_KEY, watchSettings, writeSettings } from "../src/settings";

beforeEach(() => {
  fakeBrowser.reset();
});

/** Lets storage.onChanged listeners run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("readSettings", () => {
  it("gives the defaults when nothing is stored", async () => {
    expect(await readSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("fills in missing or invalid fields with their defaults", async () => {
    await fakeBrowser.storage.sync.set({ [SETTINGS_KEY]: { enabled: true, speed: "warp" } });
    expect(await readSettings()).toEqual({ ...DEFAULT_SETTINGS, enabled: true });
  });

  it("reads sync storage, not local", async () => {
    await fakeBrowser.storage.local.set({ [SETTINGS_KEY]: { enabled: true } });
    expect((await readSettings()).enabled).toBe(false);
  });
});

describe("writeSettings", () => {
  it("merges the change into what is stored and returns the result", async () => {
    await writeSettings({ speed: "natural" });
    const next = await writeSettings({ enabled: true });
    expect(next).toEqual({ ...DEFAULT_SETTINGS, speed: "natural", enabled: true });
    expect(await fakeBrowser.storage.sync.get(SETTINGS_KEY)).toEqual({ [SETTINGS_KEY]: next });
  });

  it("never stores an invalid value", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- an invalid value on purpose
    const next = await writeSettings({ brush: 12 as any, startDelayMs: [5, 1] });
    expect(next).toEqual(DEFAULT_SETTINGS);
  });

  it("two writes started together both land, in order", async () => {
    const [first, second] = await Promise.all([
      writeSettings({ brush: 40 }),
      writeSettings({ stopWhenUserDraws: false }),
    ]);
    expect(first).toEqual({ ...DEFAULT_SETTINGS, brush: 40 });
    expect(second).toEqual({ ...DEFAULT_SETTINGS, brush: 40, stopWhenUserDraws: false });
    expect(await readSettings()).toEqual(second);
  });

  it("a failed write rejects, and the next write still runs", async () => {
    const set = vi.spyOn(fakeBrowser.storage.sync, "set");
    set.mockRejectedValueOnce(new Error("QUOTA_BYTES_PER_ITEM quota exceeded"));
    await expect(writeSettings({ brush: 40 })).rejects.toThrow("quota");
    set.mockRestore();
    expect(await writeSettings({ speed: "natural" })).toEqual({
      ...DEFAULT_SETTINGS,
      speed: "natural",
    });
  });
});

describe("watchSettings", () => {
  it("calls the listener with the new settings after each change, until stopped", async () => {
    const seen: Settings[] = [];
    const stop = watchSettings((settings) => seen.push(settings));
    await writeSettings({ enabled: true });
    await flush();
    expect(seen).toEqual([{ ...DEFAULT_SETTINGS, enabled: true }]);

    stop();
    await writeSettings({ enabled: false });
    await flush();
    expect(seen).toHaveLength(1);
  });

  it("gives the defaults when the settings are removed", async () => {
    await writeSettings({ enabled: true });
    const seen: Settings[] = [];
    watchSettings((settings) => seen.push(settings));
    await fakeBrowser.storage.sync.remove(SETTINGS_KEY);
    await flush();
    expect(seen).toEqual([DEFAULT_SETTINGS]);
  });

  it("ignores other keys and other storage areas", async () => {
    const seen: Settings[] = [];
    watchSettings((settings) => seen.push(settings));
    await fakeBrowser.storage.sync.set({ other: 1 });
    await fakeBrowser.storage.local.set({ [SETTINGS_KEY]: { enabled: true } });
    await fakeBrowser.storage.session.set({ [SETTINGS_KEY]: { enabled: true } });
    await flush();
    expect(seen).toEqual([]);
  });
});
