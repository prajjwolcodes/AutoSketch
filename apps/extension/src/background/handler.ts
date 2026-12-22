// Runtime messages the background worker answers (docs/specs/01-architecture.md, message contracts).
import type { ExtensionMessage, MessageResponses } from "@autosketch/shared";
import type { DrawingSource } from "./drawings";
import type { StatusStore } from "./status";

export type Reply = MessageResponses[keyof MessageResponses];

/**
 * Returns a function that answers one of our messages, or returns `undefined` for anything else,
 * so the listener can leave other messages alone. Its promise never rejects.
 */
export function createMessageHandler(deps: { drawings: DrawingSource; status: StatusStore }) {
  async function answer(message: ExtensionMessage): Promise<Reply> {
    switch (message.type) {
      case "GET_DRAWING":
        try {
          return await deps.drawings.get(message.word);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          return { error: `AutoSketch couldn't get a drawing: ${reason}` };
        }
      case "STATUS":
        await deps.status.set(message.status);
        return undefined;
      case "GET_STATUS":
        return deps.status.get();
    }
  }
  return (message: unknown): Promise<Reply> | undefined =>
    isExtensionMessage(message) ? answer(message) : undefined;
}

function isExtensionMessage(value: unknown): value is ExtensionMessage {
  if (typeof value !== "object" || value === null || !("type" in value)) return false;
  switch (value.type) {
    case "GET_DRAWING":
      return "word" in value && typeof value.word === "string";
    case "STATUS":
      return (
        "status" in value &&
        typeof value.status === "object" &&
        value.status !== null &&
        "kind" in value.status
      );
    case "GET_STATUS":
      return true;
    default:
      return false;
  }
}
