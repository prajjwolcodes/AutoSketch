import type { ExtensionMessage, MessageResponse } from "@autosketch/shared";
import { browser } from "wxt/browser";

/**
 * Sends a runtime message (docs/specs/01-architecture.md) and returns the reply typed for that
 * message. The reply is not validated at runtime: the background worker is our own code.
 */
export function sendMessage<M extends ExtensionMessage>(message: M): Promise<MessageResponse<M>> {
  return browser.runtime.sendMessage<M, MessageResponse<M>>(message);
}
