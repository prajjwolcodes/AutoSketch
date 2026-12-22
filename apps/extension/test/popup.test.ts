// The popup (docs/specs/05-extension-ui.md §2–§3, T5.2): the real markup from
// entrypoints/popup/index.html, the real settings in the fake browser's sync storage, and a fake
// status, tab check and shortcut.
import { DEFAULT_SETTINGS, type Settings, type Status } from "@autosketch/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import popupHtml from "../src/entrypoints/popup/index.html?raw";
import { STATUS_KEY } from "../src/background/status";
import { browserPopupDeps, mountPopup, toMs, type PopupDeps } from "../src/popup/popup";
import { readSettings, watchSettings, writeSettings } from "../src/settings";
import { replace, stubTabsCreate, stubTabsQueryOnce } from "./fixtures/browser-stubs";

/** Lets storage.onChanged listeners and pending writes run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function loadMarkup(): void {
  const parsed = new DOMParser().parseFromString(popupHtml, "text/html");
  for (const script of parsed.querySelectorAll("script")) script.remove();
  document.body.replaceChildren(...parsed.body.childNodes);
}

const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const toggle = () => $<HTMLButtonElement>("#switch");
const statusText = () => $<HTMLElement>("#status").textContent;
const progress = () => $<HTMLElement>("#progress");
const speed = (value: string) => $<HTMLInputElement>(`input[name="speed"][value="${value}"]`);
const brush = () => $<HTMLSelectElement>("#brush");
const delayMin = () => $<HTMLInputElement>("#delay-min");
const delayMax = () => $<HTMLInputElement>("#delay-max");
const stopBox = () => $<HTMLInputElement>("#stop-when-user-draws");

function change(element: HTMLInputElement | HTMLSelectElement, value?: string): void {
  if (value !== undefined) element.value = value;
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

type Harness = {
  deps: PopupDeps;
  emitStatus(status: Status): void;
  unmount: () => void;
};

async function mount(
  options: {
    settings?: Partial<Settings>;
    status?: Status;
    tabOpen?: boolean;
    shortcut?: string;
  } = {},
): Promise<Harness> {
  if (options.settings !== undefined) await writeSettings(options.settings);
  const statusListeners = new Set<(status: Status) => void>();
  const deps: PopupDeps = {
    readSettings,
    writeSettings: vi.fn(writeSettings),
    watchSettings,
    getStatus: async () => options.status ?? { kind: "off" },
    watchStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    skribblTabOpen: async () => options.tabOpen ?? true,
    getShortcut: async () => options.shortcut ?? "Alt+Shift+D",
    openShortcutSettings: vi.fn(),
  };
  const unmount = await mountPopup(document, deps);
  return {
    deps,
    emitStatus: (status) => statusListeners.forEach((listener) => listener(status)),
    unmount,
  };
}

beforeEach(() => {
  fakeBrowser.reset();
  loadMarkup();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("popup: first render", () => {
  it("shows the stored settings: OFF, fast, auto brush, 1.0–2.5 s, stop when I draw", async () => {
    await mount();
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(toggle().classList.contains("on")).toBe(false);
    expect(speed("fast").checked).toBe(true);
    expect(speed("natural").checked).toBe(false);
    expect(brush().value).toBe("auto");
    expect(delayMin().value).toBe("1.0");
    expect(delayMax().value).toBe("2.5");
    expect(stopBox().checked).toBe(true);
    expect(statusText()).toBe("AutoSketch is off");
    expect(progress().hidden).toBe(true);
    expect($("#shortcut").textContent).toBe("Alt+Shift+D");
  });

  it("shows other stored settings", async () => {
    await mount({
      settings: {
        enabled: true,
        speed: "natural",
        brush: 32,
        startDelayMs: [0, 12_300],
        stopWhenUserDraws: false,
      },
      status: { kind: "idle" },
    });
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(toggle().classList.contains("on")).toBe(true);
    expect(speed("natural").checked).toBe(true);
    expect(speed("fast").checked).toBe(false);
    expect(brush().value).toBe("32");
    expect(delayMin().value).toBe("0.0");
    expect(delayMax().value).toBe("12.3");
    expect(stopBox().checked).toBe(false);
    expect(statusText()).toBe("Waiting for your turn…");
  });

  it("the switch is a keyboard-reachable <button role=switch> (spec 05 §2)", async () => {
    await mount();
    expect(toggle().tagName).toBe("BUTTON");
    expect(toggle().getAttribute("role")).toBe("switch");
    expect(toggle().getAttribute("aria-label")).not.toBe("");
  });

  it("an empty shortcut reads 'not set'", async () => {
    await mount({ shortcut: "" });
    expect($("#shortcut").textContent).toBe("not set");
  });

  it("keeps the Quick, Draw! attribution (CC BY 4.0) in About", async () => {
    await mount();
    const about = $<HTMLElement>(".about");
    expect(about.textContent).toContain("Quick, Draw!");
    expect(about.querySelector('a[href="https://quickdraw.withgoogle.com/data"]')).not.toBeNull();
    expect(
      about.querySelector('a[href="https://creativecommons.org/licenses/by/4.0/"]')?.textContent,
    ).toBe("CC BY 4.0");
  });
});

describe("popup: the switch", () => {
  it("a click turns it on in storage and redraws; another turns it off", async () => {
    await mount({ status: { kind: "idle" } });
    toggle().click();
    await flush();
    expect((await readSettings()).enabled).toBe(true);
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(statusText()).toBe("Waiting for your turn…");

    toggle().click();
    await flush();
    expect((await readSettings()).enabled).toBe(false);
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(statusText()).toBe("AutoSketch is off");
  });

  it("a failed write puts back what is stored", async () => {
    const popup = await mount();
    vi.mocked(popup.deps.writeSettings).mockRejectedValueOnce(
      new Error("MAX_WRITE_OPERATIONS_PER_MINUTE"),
    );
    toggle().click();
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    await flush();
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(statusText()).toBe("AutoSketch couldn't save that: MAX_WRITE_OPERATIONS_PER_MINUTE");
  });

  it("a quick double click ends where it started", async () => {
    await mount();
    toggle().click();
    expect(toggle().getAttribute("aria-checked")).toBe("true"); // before the write lands
    toggle().click();
    await flush();
    await flush();
    expect((await readSettings()).enabled).toBe(false);
    expect(toggle().getAttribute("aria-checked")).toBe("false");
  });

  it("ON with no skribbl.io tab says so, until a status comes from one", async () => {
    const popup = await mount({ settings: { enabled: true }, tabOpen: false });
    expect(statusText()).toBe("Open skribbl.io to start");
    popup.emitStatus({ kind: "idle" });
    expect(statusText()).toBe("Waiting for your turn…");
  });

  it("an 'off' status doesn't mean a tab opened", async () => {
    const popup = await mount({ settings: { enabled: true }, tabOpen: false });
    popup.emitStatus({ kind: "off" });
    expect(statusText()).toBe("Open skribbl.io to start");
  });

  it("follows a change made elsewhere (the keyboard command, another popup)", async () => {
    await mount({ status: { kind: "idle" } });
    await writeSettings({ enabled: true, brush: 20 });
    await flush();
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(brush().value).toBe("20");
    expect(statusText()).toBe("Waiting for your turn…");
  });
});

describe("popup: status and progress", () => {
  it("shows the progress bar only while drawing", async () => {
    const popup = await mount({ settings: { enabled: true }, status: { kind: "idle" } });
    popup.emitStatus({ kind: "fetching", word: "giraffe" });
    expect(statusText()).toBe("Finding a drawing for 'giraffe'…");
    expect(progress().hidden).toBe(true);

    popup.emitStatus({ kind: "drawing", word: "giraffe", progress: 0.6 });
    expect(statusText()).toBe("Drawing 'giraffe'…");
    expect(progress().hidden).toBe(false);
    expect($<HTMLProgressElement>("#progress-bar").value).toBeCloseTo(0.6);
    expect($("#progress-text").textContent).toBe("60%");

    popup.emitStatus({ kind: "done", word: "giraffe" });
    expect(statusText()).toBe("Drew 'giraffe'");
    expect(progress().hidden).toBe(true);
  });

  it("starts from the status it reads when it opens", async () => {
    await mount({
      settings: { enabled: true },
      status: { kind: "drawing", word: "cat", progress: 0.25 },
    });
    expect(statusText()).toBe("Drawing 'cat'…");
    expect($("#progress-text").textContent).toBe("25%");
  });

  it("rounds the percentage", async () => {
    await mount({
      settings: { enabled: true },
      status: { kind: "drawing", word: "cat", progress: 0.333 },
    });
    expect($("#progress-text").textContent).toBe("33%");
  });

  it("stops listening when unmounted", async () => {
    const popup = await mount({ settings: { enabled: true }, status: { kind: "idle" } });
    popup.unmount();
    popup.emitStatus({ kind: "done", word: "cat" });
    await writeSettings({ enabled: false });
    await flush();
    expect(statusText()).toBe("Waiting for your turn…");
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });
});

describe("popup: settings", () => {
  it("speed", async () => {
    await mount();
    speed("natural").checked = true;
    change(speed("natural"));
    await flush();
    expect((await readSettings()).speed).toBe("natural");
  });

  it("brush: a number for a size, 'auto' for Auto", async () => {
    const popup = await mount();
    change(brush(), "10");
    await flush();
    expect((await readSettings()).brush).toBe(10);
    change(brush(), "auto");
    await flush();
    expect((await readSettings()).brush).toBe("auto");
    expect(vi.mocked(popup.deps.writeSettings).mock.calls).toEqual([
      [{ brush: 10 }],
      [{ brush: "auto" }],
    ]);
  });

  it("stop when I draw", async () => {
    await mount();
    stopBox().checked = false;
    change(stopBox());
    await flush();
    expect((await readSettings()).stopWhenUserDraws).toBe(false);
  });

  it("start delay in seconds, stored in ms rounded to 100 ms", async () => {
    await mount();
    change(delayMin(), "0.26");
    await flush();
    expect((await readSettings()).startDelayMs).toEqual([300, 2500]);
    change(delayMax(), "4");
    await flush();
    expect((await readSettings()).startDelayMs).toEqual([300, 4000]);
    expect(delayMax().value).toBe("4.0");
  });

  it("a min above the max pulls the max up; a max below the min pulls the min down", async () => {
    await mount();
    change(delayMin(), "3");
    await flush();
    expect((await readSettings()).startDelayMs).toEqual([3000, 3000]);
    expect(delayMax().value).toBe("3.0");
    change(delayMax(), "0.5");
    await flush();
    expect((await readSettings()).startDelayMs).toEqual([500, 500]);
    expect(delayMin().value).toBe("0.5");
  });

  it("keeps the delay within 0–60 s", async () => {
    await mount();
    change(delayMax(), "99");
    await flush();
    expect((await readSettings()).startDelayMs).toEqual([1000, 60_000]);
    change(delayMin(), "-2");
    await flush();
    expect((await readSettings()).startDelayMs).toEqual([0, 60_000]);
  });

  it("an empty delay box writes nothing and gets the stored value back", async () => {
    const popup = await mount();
    change(delayMin(), "");
    await flush();
    expect(popup.deps.writeSettings).not.toHaveBeenCalled();
    expect(delayMin().value).toBe("1.0");
    change(delayMax(), "");
    await flush();
    expect(popup.deps.writeSettings).not.toHaveBeenCalled();
    expect(delayMax().value).toBe("2.5");
  });

  it("each control writes only its own field", async () => {
    const popup = await mount();
    change(brush(), "40");
    stopBox().checked = false;
    change(stopBox());
    await flush();
    expect(vi.mocked(popup.deps.writeSettings).mock.calls).toEqual([
      [{ brush: 40 }],
      [{ stopWhenUserDraws: false }],
    ]);
    expect(await readSettings()).toEqual({
      ...DEFAULT_SETTINGS,
      brush: 40,
      stopWhenUserDraws: false,
    });
  });
});

describe("popup: errors (T6.1)", () => {
  async function mountWith(overrides: Partial<PopupDeps>) {
    const popup = await mount();
    popup.unmount();
    loadMarkup();
    const deps = { ...popup.deps, ...overrides };
    return { deps, unmount: await mountPopup(document, deps) };
  }

  it("settings that can't be read: says so, shows the defaults, and the controls still work", async () => {
    await mountWith({ readSettings: () => Promise.reject(new Error("storage broke")) });
    expect(statusText()).toBe("AutoSketch couldn't read its settings: storage broke");
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(brush().value).toBe("auto");
    toggle().click();
    await flush();
    expect((await readSettings()).enabled).toBe(true);
    expect(statusText()).toBe("Waiting for your turn…"); // a write worked: the error goes
  });

  it("a status that can't be fetched: says so", async () => {
    await mountWith({ getStatus: () => Promise.reject(new Error("no receiver")) });
    expect(statusText()).toBe("AutoSketch couldn't get its status: no receiver");
  });

  it("the first error wins when both reads fail", async () => {
    await mountWith({
      readSettings: () => Promise.reject(new Error("a")),
      getStatus: () => Promise.reject(new Error("b")),
    });
    expect(statusText()).toBe("AutoSketch couldn't read its settings: a");
  });

  it("tabs that can't be listed count as a skribbl.io tab being open", async () => {
    await writeSettings({ enabled: true });
    await mountWith({
      skribblTabOpen: () => Promise.reject(new Error("no tabs")),
      getStatus: async () => ({ kind: "idle" }),
    });
    expect(statusText()).toBe("Waiting for your turn…");
  });

  it("a shortcut that can't be read leaves the default", async () => {
    await mountWith({ getShortcut: () => Promise.reject(new Error("no commands")) });
    expect($("#shortcut").textContent).toBe("Alt+Shift+D");
  });

  it("a failed write whose re-read fails too keeps what it showed before the change", async () => {
    const { deps } = await mountWith({
      writeSettings: () => Promise.reject(new Error("quota")),
    });
    deps.readSettings = () => Promise.reject(new Error("still broken")); // read when saving
    toggle().click();
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    await flush();
    expect(statusText()).toBe("AutoSketch couldn't save that: quota");
    expect(toggle().getAttribute("aria-checked")).toBe("false");
  });
});

describe("popup: shortcut link", () => {
  it("opens the browser's shortcut settings instead of following the link", async () => {
    const popup = await mount();
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    $("#change-shortcut").dispatchEvent(click);
    expect(popup.deps.openShortcutSettings).toHaveBeenCalledOnce();
    expect(click.defaultPrevented).toBe(true);
  });
});

describe("toMs", () => {
  it.each<[string, number | null]>([
    ["1", 1000],
    ["2.5", 2500],
    ["0.04", 0],
    ["0.05", 100],
    ["1.26", 1300],
    ["0", 0],
    ["-1", 0],
    ["60", 60_000],
    ["61", 60_000],
    ["", null],
    ["  ", null],
    ["abc", null],
    ["Infinity", null],
  ])("%j → %j", (value, ms) => {
    expect(toMs(value)).toBe(ms);
  });
});

describe("browserPopupDeps", () => {
  it("skribblTabOpen asks for tabs on skribbl.io by URL pattern", async () => {
    const query = stubTabsQueryOnce([]);
    expect(await browserPopupDeps().skribblTabOpen()).toBe(false);
    expect(query).toHaveBeenCalledWith({ url: ["https://skribbl.io/*"] });
    stubTabsQueryOnce([{ id: 7, url: "https://skribbl.io/?abc" }]);
    expect(await browserPopupDeps().skribblTabOpen()).toBe(true);
  });

  it("watchStatus follows the status key in session storage only", async () => {
    const listener = vi.fn();
    const stop = browserPopupDeps().watchStatus(listener);
    const drawing: Status = { kind: "drawing", word: "cat", progress: 0.5 };
    await fakeBrowser.storage.local.set({ [STATUS_KEY]: { kind: "idle" } });
    await fakeBrowser.storage.session.set({ other: 1 });
    await fakeBrowser.storage.session.set({ [STATUS_KEY]: drawing });
    await flush();
    expect(listener.mock.calls).toEqual([[drawing]]);
    stop();
    await fakeBrowser.storage.session.set({ [STATUS_KEY]: { kind: "idle" } });
    await flush();
    expect(listener).toHaveBeenCalledOnce();
  });

  it("T6.1: a shortcuts tab that can't be opened is dropped (no unhandled rejection)", async () => {
    const restore = replace(fakeBrowser.tabs, "create", () =>
      Promise.reject(new Error("no window")),
    );
    try {
      browserPopupDeps().openShortcutSettings();
      await flush();
    } finally {
      restore();
    }
  });

  it("opens chrome://extensions/shortcuts, or edge:// in Edge", () => {
    const create = stubTabsCreate();
    const agent = vi.spyOn(navigator, "userAgent", "get");
    agent.mockReturnValue("Mozilla/5.0 … Chrome/143.0.0.0 Safari/537.36");
    browserPopupDeps().openShortcutSettings();
    agent.mockReturnValue("Mozilla/5.0 … Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0");
    browserPopupDeps().openShortcutSettings();
    expect(create.mock.calls).toEqual([
      [{ url: "chrome://extensions/shortcuts" }],
      [{ url: "edge://extensions/shortcuts" }],
    ]);
  });
});
