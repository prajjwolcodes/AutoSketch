// Stubs for the parts of `browser` that WXT's fake browser leaves unimplemented (they throw), or
// that a test needs to answer itself. Restore them with vi.restoreAllMocks().
import { vi } from "vitest";
import type { Browser } from "wxt/browser";
import { fakeBrowser } from "wxt/testing/fake-browser";

// Chrome's typings list the callback overload last, and vi.spyOn types a spy from the last
// overload, so a promise-returning implementation needs `as never`. The code under test uses the
// promise forms.

/** `commands.getAll()` answers `commands`. */
export function stubCommands(commands: Browser.commands.Command[]) {
  return vi
    .spyOn(fakeBrowser.commands, "getAll")
    .mockImplementation((() => Promise.resolve(commands)) as never);
}

/** `tabs.query()` answers `tabs` once. */
export function stubTabsQueryOnce(tabs: Partial<Browser.tabs.Tab>[]) {
  return vi
    .spyOn(fakeBrowser.tabs, "query")
    .mockImplementationOnce((() => Promise.resolve(tabs)) as never);
}

/** `action.setIcon()` resolves; returns the spy. */
export function stubSetIcon() {
  return vi
    .spyOn(fakeBrowser.action, "setIcon")
    .mockImplementation((() => Promise.resolve()) as never);
}

/** `tabs.create()` resolves without making a tab; returns the spy. */
export function stubTabsCreate() {
  return vi
    .spyOn(fakeBrowser.tabs, "create")
    .mockImplementation((() => Promise.resolve({})) as never);
}

/**
 * Replaces `object[key]` with `value`; returns a function that puts the original back. Not a spy on
 * purpose: Vitest's spies attach handlers to the promises they return (to record results), so a
 * rejection from a spy never counts as unhandled, and a missing `.catch` would go unnoticed.
 */
export function replace<T extends object, K extends keyof T>(object: T, key: K, value: unknown) {
  const original = object[key];
  object[key] = value as T[K];
  return () => {
    object[key] = original;
  };
}
