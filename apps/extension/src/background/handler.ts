// Runtime messages the background worker answers (docs/specs/01-architecture.md, message contracts).
import {
  BRUSH_SIZE_VALUES,
  type ExtensionMessage,
  type MessageResponses,
  type SceneRequest,
} from "@autosketch/shared";
import { describeError } from "../contain";
import type { DrawingSource } from "./drawings";
import type { Miss, MissedWordsStore } from "./missed";
import type { WordResolver } from "./resolve";
import type { StatusStore } from "./status";

export type Reply = MessageResponses[keyof MessageResponses];

/**
 * Returns a function that answers one of our messages, or returns `undefined` for anything else,
 * so the listener can leave other messages alone. Its promise never rejects.
 */
export function createMessageHandler(deps: {
  drawings: Pick<DrawingSource, "get">;
  words: WordResolver;
  status: StatusStore;
  missed: Pick<MissedWordsStore, "add" | "clear">;
}) {
  /** Spec 07 §7. Not awaited: the reply doesn't wait for storage, and a failed write is dropped. */
  const record = (misses: Miss[]) => void deps.missed.add(misses).catch(() => {});

  async function answer(message: ExtensionMessage): Promise<Reply> {
    switch (message.type) {
      case "GET_DRAWING":
        try {
          const another = message.another === true;
          const reply = await deps.drawings.get(message.word, {
            another,
            ...(message.scene === undefined ? {} : { scene: message.scene }),
          });
          // A turn word with no drawing; not errors or another language.
          if ("matched" in reply && !reply.matched && reply.reason === "no-category") {
            record([{ word: message.word, turn: true }]);
          }
          return reply;
        } catch (error) {
          return { error: `AutoSketch couldn't get a drawing: ${describeError(error)}` };
        }
      case "RESOLVE_WORDS":
        try {
          const reply = await deps.words.resolve(message.words);
          if ("results" in reply) {
            const missed = reply.results.filter((result) => !result.drawable);
            record(missed.map(({ word }) => ({ word, turn: false })));
          }
          return reply;
        } catch (error) {
          return { error: `AutoSketch couldn't check the words: ${describeError(error)}` };
        }
      case "CLEAR_MISSED_WORDS":
        try {
          await deps.missed.clear();
          return { ok: true };
        } catch (error) {
          return { error: `AutoSketch couldn't clear the list: ${describeError(error)}` };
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

/** The most pixels on a side that a scene is composed for. The game's canvas is 800 × 600. */
const MAX_CANVAS_SIDE = 4_000;

function isSceneRequest(value: unknown): value is SceneRequest {
  if (typeof value !== "object" || value === null) return false;
  const { width, height, brush, alone } = value as Record<string, unknown>;
  const isSide = (side: unknown) =>
    Number.isInteger(side) && (side as number) > 0 && (side as number) <= MAX_CANVAS_SIDE;
  return (
    isSide(width) &&
    isSide(height) &&
    BRUSH_SIZE_VALUES.some((size) => size === brush) &&
    (alone === undefined || alone === true)
  );
}

function isExtensionMessage(value: unknown): value is ExtensionMessage {
  if (typeof value !== "object" || value === null || !("type" in value)) return false;
  switch (value.type) {
    case "GET_DRAWING":
      return (
        "word" in value &&
        typeof value.word === "string" &&
        (!("another" in value) || value.another === true) &&
        (!("scene" in value) || isSceneRequest(value.scene))
      );
    case "RESOLVE_WORDS":
      return (
        "words" in value &&
        Array.isArray(value.words) &&
        value.words.every((word: unknown) => typeof word === "string")
      );
    case "STATUS":
      return (
        "status" in value &&
        typeof value.status === "object" &&
        value.status !== null &&
        "kind" in value.status
      );
    case "GET_STATUS":
    case "CLEAR_MISSED_WORDS":
      return true;
    default:
      return false;
  }
}
