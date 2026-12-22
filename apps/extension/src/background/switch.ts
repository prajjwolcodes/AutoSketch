// The switch's toolbar look and keyboard command (docs/specs/05-extension-ui.md §3, T5.3): the badge
// says ON in green while the switch is on, and the icon is grey while it is off.
import type { Settings } from "@autosketch/shared";

/** The command in the manifest; its key is set in `chrome://extensions/shortcuts`. */
export const TOGGLE_COMMAND = "toggle-bot";
export const BADGE_ON_TEXT = "ON";
export const BADGE_ON_COLOR = "#22c55e";
const ICON_SIZES = [16, 32, 48, 128] as const;

/**
 * Icon paths for `action.setIcon` and the manifest's `action.default_icon` (public/icon/ and
 * public/icon-off/). Relative to the extension root, where background.js is, so both read them.
 */
export function iconPaths(on: boolean): Record<`${(typeof ICON_SIZES)[number]}`, string> {
  const folder = on ? "icon" : "icon-off";
  return Object.fromEntries(ICON_SIZES.map((size) => [size, `${folder}/${size}.png`])) as Record<
    `${(typeof ICON_SIZES)[number]}`,
    string
  >;
}

/** The part of `chrome.action` used here. */
export type ActionArea = {
  setBadgeText(details: { text: string }): Promise<void>;
  setBadgeBackgroundColor(details: { color: string }): Promise<void>;
  setIcon(details: { path: Record<string, string> }): Promise<void>;
};

/**
 * Badge and icon for the switch. The calls go out together. A failure, thrown or rejected (the
 * worker closing), is dropped: the next start or change sets them again.
 */
export async function showSwitch(action: ActionArea, enabled: boolean): Promise<void> {
  try {
    await Promise.all([
      action.setBadgeText({ text: enabled ? BADGE_ON_TEXT : "" }),
      action.setBadgeBackgroundColor({ color: BADGE_ON_COLOR }),
      action.setIcon({ path: iconPaths(enabled) }),
    ]);
  } catch {
    // Nothing to do; see above.
  }
}

/** The keyboard command: flips the switch in storage, where every context picks it up. */
export async function toggleSwitch(settings: {
  read(): Promise<Settings>;
  write(patch: Partial<Settings>): Promise<Settings>;
}): Promise<Settings> {
  const { enabled } = await settings.read();
  return settings.write({ enabled: !enabled });
}
