// The popup (docs/specs/05-extension-ui.md §2–§3, T5.2): the switch, the status with progress, the
// settings, the missed words (spec 07 §7, T8.6), the shortcuts and the About line. It binds the
// markup in entrypoints/popup/index.html.
// Every control writes to chrome.storage.sync; the page redraws from storage changes, so it also
// follows the keyboard command or another popup.
import {
  DEFAULT_SETTINGS,
  IMAGE_DETAIL_VALUES,
  MAX_START_DELAY_MS,
  parseMissedWords,
  type BrushSize,
  type ClearMissedWordsReply,
  type DrawingStyle,
  type MissedWord,
  type Settings,
  type Speed,
  type Status,
} from "@autosketch/shared";
import { browser } from "wxt/browser";
import { resolveApiBase } from "../api-base";
import { ANOTHER_COMMAND } from "../background/another";
import { MISSED_KEY } from "../background/missed";
import { STATUS_KEY } from "../background/status";
import { TOGGLE_COMMAND } from "../background/switch";
import { describeError } from "../contain";
import { sendMessage } from "../messaging";
import { readSettings, watchSettings, writeSettings } from "../settings";
import { readShortcut, shortcutLabel } from "../shortcut";
import { SKRIBBL_MATCHES } from "../skribbl/selectors";
import { iconArtists, iconCreditText, NOTICE_PATH } from "./credits";
import { describeStatus } from "./status-text";

export type PopupDeps = {
  readSettings(): Promise<Settings>;
  writeSettings(patch: Partial<Settings>): Promise<Settings>;
  watchSettings(listener: (settings: Settings) => void): () => void;
  getStatus(): Promise<Status>;
  watchStatus(listener: (status: Status) => void): () => void;
  skribblTabOpen(): Promise<boolean>;
  /** A keyboard command's shortcut, or "" if it has none. */
  getShortcut(command: string): Promise<string>;
  openShortcutSettings(): void;
  /** The missed-words list, newest first (spec 07 §7). */
  getMissedWords(): Promise<MissedWord[]>;
  watchMissedWords(listener: (words: MissedWord[]) => void): () => void;
  /** Asks the background, the list's only writer, to empty it. */
  clearMissedWords(): Promise<ClearMissedWordsReply>;
  /** `navigator.clipboard.writeText`, from the click. */
  copyText(text: string): Promise<void>;
  /** The API's base URL (`resolveApiBase`), for the icon licences' link. */
  apiBase: string;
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
  const styles = [...doc.querySelectorAll<HTMLInputElement>('input[name="drawing-style"]')];
  const speeds = [...doc.querySelectorAll<HTMLInputElement>('input[name="speed"]')];
  const brush = find<HTMLSelectElement>("#brush");
  const delayMin = find<HTMLInputElement>("#delay-min");
  const delayMax = find<HTMLInputElement>("#delay-max");
  const stopWhenUserDraws = find<HTMLInputElement>("#stop-when-user-draws");
  const imageDetail = find<HTMLInputElement>("#image-detail");
  const imageDetailName = find<HTMLElement>("#image-detail-name");
  /** Each keyboard command and where its shortcut is shown. */
  const shortcuts: [command: string, HTMLElement][] = [
    [TOGGLE_COMMAND, find<HTMLElement>("#shortcut")],
    [ANOTHER_COMMAND, find<HTMLElement>("#shortcut-another")],
  ];
  const changeShortcut = find<HTMLAnchorElement>("#change-shortcut");
  const missed = find<HTMLDetailsElement>("#missed");
  const missedCount = find<HTMLElement>("#missed-count");
  const missedList = find<HTMLUListElement>("#missed-list");
  const missedCopy = find<HTMLButtonElement>("#missed-copy");
  const missedClear = find<HTMLButtonElement>("#missed-clear");
  const missedNote = find<HTMLElement>("#missed-note");
  const missedText = find<HTMLTextAreaElement>("#missed-text");
  // The icon sets' and artists' credit (spec 08 §6), which the icon pipeline writes.
  const artists = iconArtists();
  find<HTMLElement>("#icon-credits").textContent = iconCreditText();
  find<HTMLElement>("#icon-artist-count").textContent = String(artists.count);
  find<HTMLElement>("#icon-artists").textContent = artists.text;
  find<HTMLAnchorElement>("#icon-licences").href = `${deps.apiBase}${NOTICE_PATH}`;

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
  // A list that can't be read is shown as empty, so the section stays hidden.
  let missedWords: MissedWord[] = await deps.getMissedWords().catch(() => []);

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
    for (const radio of styles) radio.checked = radio.value === settings.drawingStyle;
    for (const radio of speeds) radio.checked = radio.value === settings.speed;
    brush.value = String(settings.brush);
    delayMin.value = seconds(settings.startDelayMs[0]);
    delayMax.value = seconds(settings.startDelayMs[1]);
    stopWhenUserDraws.checked = settings.stopWhenUserDraws;
    imageDetail.value = String(IMAGE_DETAIL_VALUES.indexOf(settings.imageDetail));
    nameImageDetail();
  }

  /** The level that the slider is at. */
  const chosenDetail = () =>
    IMAGE_DETAIL_VALUES[Number(imageDetail.value)] ?? DEFAULT_SETTINGS.imageDetail;
  /** Its name beside it, which screen readers say instead of the slider's number. */
  function nameImageDetail(): void {
    imageDetailName.textContent = chosenDetail();
    imageDetail.setAttribute("aria-valuetext", chosenDetail());
  }

  /** Hidden when empty; newest first, with ×count above 1 and a dot for a turn word. */
  function renderMissed(): void {
    missed.hidden = missedWords.length === 0;
    missedCount.textContent = String(missedWords.length);
    missedList.replaceChildren(
      ...missedWords.map(({ word, count, turn }) => {
        const item = doc.createElement("li");
        item.textContent = word;
        if (count > 1) {
          const times = doc.createElement("span");
          times.className = "count";
          times.textContent = `×${count}`;
          item.append(times);
        }
        if (turn) {
          const dot = doc.createElement("span");
          dot.className = "turn";
          dot.title = "Came up on your turn";
          dot.textContent = "●";
          item.append(dot);
        }
        return item;
      }),
    );
    if (!missedText.hidden) missedText.value = wordsText();
  }

  const wordsText = () => missedWords.map(({ word }) => word).join("\n");

  const render = () => {
    renderSettings();
    renderStatus();
    renderMissed();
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
  for (const radio of styles) {
    radio.addEventListener(
      "change",
      () => void save({ drawingStyle: radio.value as DrawingStyle }),
    );
  }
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
  // Named while it moves, stored when it is let go.
  imageDetail.addEventListener("input", nameImageDetail);
  imageDetail.addEventListener("change", () => void save({ imageDetail: chosenDetail() }));
  // Spec 07 §7: copied from the click; if the clipboard refuses, the words are shown to select.
  missedCopy.addEventListener("click", () => {
    deps.copyText(wordsText()).then(
      () => {
        missedText.hidden = true;
        missedNote.textContent = "Copied";
      },
      () => {
        missedText.hidden = false;
        missedText.value = wordsText();
        missedText.select();
        missedNote.textContent = "Select the words and copy them";
      },
    );
  });
  missedClear.addEventListener("click", () => {
    deps.clearMissedWords().then(
      (reply) => {
        if ("error" in reply) missedNote.textContent = reply.error;
        else {
          missedWords = [];
          missedText.hidden = true;
          missedNote.textContent = "";
          renderMissed();
        }
      },
      (error: unknown) => {
        missedNote.textContent = `AutoSketch couldn't clear the list: ${describeError(error)}`;
      },
    );
  });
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
  const unwatchMissed = deps.watchMissedWords((next) => {
    missedWords = next;
    renderMissed();
  });

  render();
  // If the commands can't be read, the markup's defaults stay.
  await Promise.all(
    shortcuts.map(([command, element]) =>
      deps.getShortcut(command).then(
        (keys) => (element.textContent = shortcutLabel(keys)),
        () => {},
      ),
    ),
  );

  return () => {
    unwatchSettings();
    unwatchStatus();
    unwatchMissed();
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
    // Read here; only the background writes it.
    getMissedWords: async () =>
      parseMissedWords((await browser.storage.local.get(MISSED_KEY))[MISSED_KEY]),
    watchMissedWords(listener) {
      const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
        const change = changes[MISSED_KEY];
        if (area === "local" && change !== undefined) listener(parseMissedWords(change.newValue));
      };
      browser.storage.onChanged.addListener(onChanged);
      return () => browser.storage.onChanged.removeListener(onChanged);
    },
    clearMissedWords: () => sendMessage({ type: "CLEAR_MISSED_WORDS" }),
    copyText: (text) => navigator.clipboard.writeText(text),
    apiBase: resolveApiBase(import.meta.env.WXT_API_BASE),
    openShortcutSettings() {
      // Edge has its own scheme for the same page.
      const scheme = navigator.userAgent.includes("Edg/") ? "edge" : "chrome";
      browser.tabs.create({ url: `${scheme}://extensions/shortcuts` }).catch(() => {});
    },
  };
}
