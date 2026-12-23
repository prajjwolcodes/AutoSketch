// The "Draw another" keyboard command (docs/specs/01-architecture.md, T9.2): the same as a press of
// the button on the page, so the background only passes it on.
import type { DrawAnotherMessage } from "@autosketch/shared";

/** The command in the manifest; its key is set in `chrome://extensions/shortcuts`. */
export const ANOTHER_COMMAND = "draw-another";

/** The part of `chrome.tabs` used here; `sendMessage` to a tab needs no permission. */
export type TabMessages = { sendMessage(tabId: number, message: unknown): Promise<unknown> };

/**
 * Tells the tab the command was pressed in. Nobody listens on another site, on an open skribbl.io
 * tab from before the extension was updated, or while the switch is OFF: that failure is dropped.
 */
export async function sendDrawAnother(
  tabs: TabMessages,
  tab: { id?: number | undefined } | undefined,
): Promise<void> {
  if (tab?.id === undefined) return;
  try {
    await tabs.sendMessage(tab.id, { type: "DRAW_ANOTHER" } satisfies DrawAnotherMessage);
  } catch {
    // See above.
  }
}
