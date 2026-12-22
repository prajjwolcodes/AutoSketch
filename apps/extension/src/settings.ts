// Settings storage (docs/specs/01-architecture.md, T5.1): `chrome.storage.sync` under `settings`,
// always read through `sanitizeSettings`, so missing or invalid fields get their defaults. Contexts
// that keep settings must follow changes with `watchSettings`; nothing caches them otherwise.
import { sanitizeSettings, type Settings } from "@autosketch/shared";
import { browser } from "wxt/browser";

export const SETTINGS_KEY = "settings";

export async function readSettings(): Promise<Settings> {
  const stored = await browser.storage.sync.get(SETTINGS_KEY);
  return sanitizeSettings(stored[SETTINGS_KEY]);
}

// Writes in this context, one after another: each reads what the last one stored, so two changes
// made at once (two popup controls, a double click) both land.
let lastWrite: Promise<unknown> = Promise.resolve();

/** Merges `patch` into the stored settings and returns the result. */
export function writeSettings(patch: Partial<Settings>): Promise<Settings> {
  const write = lastWrite.then(async () => {
    const next = sanitizeSettings({ ...(await readSettings()), ...patch });
    await browser.storage.sync.set({ [SETTINGS_KEY]: next });
    return next;
  });
  lastWrite = write.catch(() => {}); // a failed write doesn't stop the next
  return write;
}

/** Calls `listener` with the new settings whenever they change. Returns a function that stops it. */
export function watchSettings(listener: (settings: Settings) => void): () => void {
  const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    const change = changes[SETTINGS_KEY];
    if (area === "sync" && change !== undefined) listener(sanitizeSettings(change.newValue));
  };
  browser.storage.onChanged.addListener(onChanged);
  return () => browser.storage.onChanged.removeListener(onChanged);
}
