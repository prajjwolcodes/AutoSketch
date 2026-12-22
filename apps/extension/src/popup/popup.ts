// The popup (docs/specs/05-extension-ui.md §2–§3, T5.2): the switch, the status with progress, the
// settings, the shortcut and the About line. It binds the markup in entrypoints/popup/index.html.
// Every control writes to chrome.storage.sync; the page redraws from storage changes, so it also
// follows the keyboard command or another popup.
import {
  DEFAULT_SETTINGS,
  MAX_START_DELAY_MS,
  type BrushSize,
  type Settings,
  type Speed,
  type Status,
} from "@autosketch/shared";
import { browser } from "wxt/browser";
import { STATUS_KEY } from "../background/status";
import { describeError } from "../contain";
import { sendMessage } from "../messaging";
import { readSettings, watchSettings, writeSettings } from "../settings";
import { readShortcut, shortcutLabel } from "../shortcut";
import { SKRIBBL_MATCHES } from "../skribbl/selectors";
import { describeStatus } from "./status-text";

export type PopupDeps = {
  readSettings(): Promise<Settings>;
  writeSettings(patch: Partial<Settings>): Promise<Settings>;
  watchSettings(listener: (settings: Settings) => void): () => void;
  getStatus(): Promise<Status>;
  watchStatus(listener: (status: Status) => void): () => void;
  skribblTabOpen(): Promise<boolean>;
  /** The keyboard command's shortcut, or "" if it has none. */
  getShortcut(): Promise<string>;
  openShortcutSettings(): void;
};

/** Binds the popup's markup in `doc`; returns a function that stops listening. */
export async function mountPopup(doc: Document, deps: PopupDeps): Promise<() => void> {
  const find = <T extends Element>(selector: string): T => {
    const element = doc.querySelector<T>(selector);
    if (element === null) throw new Error(`popup: no ${selector}`);
    return element;
  };
  const toggle = find<HTMLButtonElement>("#switch");
  const statusText = find<HTMLElement>("#status");
  const progress = find<HTMLElement>("#progress");
  const progressBar = find<HTMLProgressElement>("#progress-bar");
  const progressText = find<HTMLElement>("#progress-text");
  const speeds = [...doc.querySelectorAll<HTMLInputElement>('input[name="speed"]')];
  const brush = find<HTMLSelectElement>("#brush");
  const delayMin = find<HTMLInputElement>("#delay-min");
  const delayMax = find<HTMLInputElement>("#delay-max");
  const stopWhenUserDraws = find<HTMLInputElement>("#stop-when-user-draws");
  const shortcut = find<HTMLElement>("#shortcut");
  const changeShortcut = find<HTMLAnchorElement>("#change-shortcut");

  // T6.1: a failed read or write shows in the status line, and the popup keeps working.
  /** The popup's own error, shown instead of the status until a write succeeds. */
  let popupError: string | null = null;
  let settings: Settings = await deps.readSettings().catch((error: unknown) => {
    popupError = `AutoSketch couldn't read its settings: ${describeError(error)}`;
    return { ...DEFAULT_SETTINGS };
  });
  let status: Status = await deps.getStatus().catch((error: unknown): Status => {
    popupError ??= `AutoSketch couldn't get its status: ${describeError(error)}`;
    return { kind: "off" };
  });
  // If the tabs can't be listed, say "waiting" rather than "open skribbl.io".
  let skribblTabOpen = await deps.skribblTabOpen().catch(() => true);

  function renderStatus(): void {
    const view =
      popupError === null
        ? describeStatus(status, { enabled: settings.enabled, skribblTabOpen })
        : { text: popupError, progress: null };
    statusText.textContent = view.text;
    progress.hidden = view.progress === null;
    if (view.progress !== null) {
      progressBar.value = view.progress;
      progressText.textContent = `${Math.round(view.progress * 100)}%`;
    }
  }

  function renderSettings(): void {
    toggle.setAttribute("aria-checked", String(settings.enabled));
    toggle.classList.toggle("on", settings.enabled);
    for (const radio of speeds) radio.checked = radio.value === settings.speed;
    brush.value = String(settings.brush);
    delayMin.value = seconds(settings.startDelayMs[0]);
    delayMax.value = seconds(settings.startDelayMs[1]);
    stopWhenUserDraws.checked = settings.stopWhenUserDraws;
  }

  const render = () => {
    renderSettings();
    renderStatus();
  };
  // Shown at once, so a quick second click flips what the first one set; then what was stored,
  // or, if the write failed, what is still stored.
  const save = async (patch: Partial<Settings>) => {
    const before = settings;
    settings = { ...settings, ...patch };
    render();
    try {
      settings = await deps.writeSettings(patch);
      popupError = null;
    } catch (error) {
      popupError = `AutoSketch couldn't save that: ${describeError(error)}`;
      settings = await deps.readSettings().catch(() => before);
    }
    render();
  };

  toggle.addEventListener("click", () => void save({ enabled: !settings.enabled }));
  for (const radio of speeds) {
    radio.addEventListener("change", () => void save({ speed: radio.value as Speed }));
  }
  brush.addEventListener(
    "change",
    () =>
      void save({ brush: brush.value === "auto" ? "auto" : (Number(brush.value) as BrushSize) }),
  );
  // A changed end pulls the other along, so min ≤ max always holds; a value that isn't a number
  // puts the stored one back.
  const onDelay = (changed: "min" | "max") => {
    const min = toMs(delayMin.value);
    const max = toMs(delayMax.value);
    if (min === null || max === null) return renderSettings();
    void save({
      startDelayMs: changed === "min" ? [min, Math.max(min, max)] : [Math.min(min, max), max],
    });
  };
  delayMin.addEventListener("change", () => onDelay("min"));
  delayMax.addEventListener("change", () => onDelay("max"));
  stopWhenUserDraws.addEventListener(
    "change",
    () => void save({ stopWhenUserDraws: stopWhenUserDraws.checked }),
  );
  changeShortcut.addEventListener("click", (event) => {
    event.preventDefault();
    deps.openShortcutSettings();
  });

  const unwatchSettings = deps.watchSettings((next) => {
    settings = next;
    render();
  });
  const unwatchStatus = deps.watchStatus((next) => {
    status = next;
    // A tab may have opened since: a status from a content script means one is open.
    if (next.kind !== "off") skribblTabOpen = true;
    renderStatus();
  });

  render();
  // If the commands can't be read, the markup's default stays.
  await deps.getShortcut().then(
    (keys) => (shortcut.textContent = shortcutLabel(keys)),
    () => {},
  );

  return () => {
    unwatchSettings();
    unwatchStatus();
  };
}

/** "1.0" for 1000 ms. */
function seconds(ms: number): string {
  return (ms / 1000).toFixed(1);
}

/** Seconds typed in the popup → ms, rounded to 100 ms and kept within 0–60 s; null if not a number. */
export function toMs(value: string): number | null {
  if (value.trim() === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.min(MAX_START_DELAY_MS, Math.max(0, Math.round(number * 10) * 100));
}

/** The real browser behind the popup. */
export function browserPopupDeps(): PopupDeps {
  return {
    readSettings,
    writeSettings,
    watchSettings,
    getStatus: () => sendMessage({ type: "GET_STATUS" }),
    watchStatus(listener) {
      const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
        const change = changes[STATUS_KEY];
        if (area === "session" && change?.newValue !== undefined)
          listener(change.newValue as Status);
      };
      browser.storage.onChanged.addListener(onChanged);
      return () => browser.storage.onChanged.removeListener(onChanged);
    },
    // The skribbl.io host permission lets the query match tab URLs without the "tabs" permission.
    skribblTabOpen: async () =>
      (await browser.tabs.query({ url: [...SKRIBBL_MATCHES] })).length > 0,
    getShortcut: readShortcut,
    openShortcutSettings() {
      // Edge has its own scheme for the same page.
      const scheme = navigator.userAgent.includes("Edg/") ? "edge" : "chrome";
      browser.tabs.create({ url: `${scheme}://extensions/shortcuts` }).catch(() => {});
    },
  };
}
