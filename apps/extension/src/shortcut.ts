// The keyboard command's current shortcut (spec 05 §2, §4). The user can change or remove it in
// chrome://extensions/shortcuts, so the popup and the welcome page read it instead of assuming.
import { browser } from "wxt/browser";
import { TOGGLE_COMMAND } from "./background/switch";

/** The shortcut for the switch, e.g. "Alt+Shift+D", or "" if it has none. */
export async function readShortcut(): Promise<string> {
  const commands = await browser.commands.getAll();
  return commands.find((command) => command.name === TOGGLE_COMMAND)?.shortcut ?? "";
}

/** How to show it: the keys, or "not set". */
export function shortcutLabel(keys: string): string {
  return keys === "" ? "not set" : keys;
}
