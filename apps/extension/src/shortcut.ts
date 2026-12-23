// The keyboard commands' current shortcuts (spec 05 §2, §4). The user can change or remove them in
// chrome://extensions/shortcuts, so the popup and the welcome page read them instead of assuming.
import { browser } from "wxt/browser";
import { TOGGLE_COMMAND } from "./background/switch";

/** The command's shortcut (default: the switch's), e.g. "Alt+Shift+D", or "" if it has none. */
export async function readShortcut(name: string = TOGGLE_COMMAND): Promise<string> {
  const commands = await browser.commands.getAll();
  return commands.find((command) => command.name === name)?.shortcut ?? "";
}

/** How to show it: the keys, or "not set". */
export function shortcutLabel(keys: string): string {
  return keys === "" ? "not set" : keys;
}
