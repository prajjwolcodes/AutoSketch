// Extension settings, status and runtime messages (docs/specs/01-architecture.md).
import type { DrawingResponse, MatchVia, SourceKind } from "./api";
import type { QDDrawing } from "./drawing";

export type Speed = "fast" | "natural";

/** skribbl.io's brush presets, smallest to largest (docs/specs/02-skribbl-integration.md §1). */
export type BrushSize = 4 | 10 | 20 | 32 | 40;

/** Stored in `chrome.storage.sync` under the key `settings`. */
export type Settings = {
  /** Master switch. Default `false`. */
  enabled: boolean;
  /** Default `"fast"`. */
  speed: Speed;
  /** Default `"auto"` (size picked from the canvas width, spec 03 §4). */
  brush: "auto" | BrushSize;
  /** Random delay before drawing starts, in ms. Default `[1000, 2500]`. */
  startDelayMs: [min: number, max: number];
  /** Default `true`. */
  stopWhenUserDraws: boolean;
};

export type AbortReason = "switched-off" | "user-drew" | "turn-ended";

export type Status =
  | { kind: "off" }
  /** Switched on, not my turn. */
  | { kind: "idle" }
  | { kind: "fetching"; word: string }
  /** `progress` runs from 0 to 1. */
  | { kind: "drawing"; word: string; progress: number }
  | { kind: "done"; word: string }
  | { kind: "no-match"; word: string }
  /** `planSchedule` returned an empty plan: too little time left to draw anything (spec 01, spec 03 §3). */
  | { kind: "no-time"; word: string }
  /** Switched on mid-turn and the turn failed the blank-canvas / 10 s check: drawing next turn (spec 01). */
  | { kind: "late-start" }
  | { kind: "aborted"; reason: AbortReason }
  /** Includes the "skribbl.io changed" self-check failure. */
  | { kind: "error"; message: string };

/** Content script → background: get a drawing for the word. */
export type GetDrawingMessage = { type: "GET_DRAWING"; word: string };
/** A drawing, the API's no-match, or why the background couldn't get one (network, HTTP 429/5xx, bad JSON). */
export type GetDrawingReply =
  TurnDrawing | Extract<DrawingResponse, { matched: false }> | { error: string };
/**
 * A drawing for the turn word, from the background's cache. Not the API's wire type: `source` is
 * read from the category (`icons:<key>` is an icon, spec 08 §5), and the icon set's credit stays
 * with the cached category's `attribution`. *(v1.1, T8.9)*
 */
export type TurnDrawing = {
  matched: true;
  word: string;
  category: string;
  via: MatchVia;
  source: SourceKind;
  drawing: QDDrawing;
  attribution: string;
};
/** Content script → background: which of the offered words can be drawn (spec 07 §5). */
export type ResolveWordsMessage = { type: "RESOLVE_WORDS"; words: string[] };
/** Whether one word can be drawn, and from which source. */
export type WordResolution = { word: string; drawable: boolean; source: SourceKind | null };
/** One result per word asked, or why the background couldn't tell (the `GET_DRAWING` error texts). */
export type ResolveReply = { results: WordResolution[] } | { error: string };
/** Popup → background: empty the missed-words list (spec 07 §7); the background is its only writer. */
export type ClearMissedWordsMessage = { type: "CLEAR_MISSED_WORDS" };
export type ClearMissedWordsReply = { ok: true } | { error: string };
/** Content script → background: report the current status. */
export type StatusMessage = { type: "STATUS"; status: Status };
/** Popup → background: read the current status. */
export type GetStatusMessage = { type: "GET_STATUS" };

export type ExtensionMessage =
  | GetDrawingMessage
  | ResolveWordsMessage
  | StatusMessage
  | GetStatusMessage
  | ClearMissedWordsMessage;

/** The reply to each message type. Adding a message type without an entry here is a type error. */
export type MessageResponses = {
  GET_DRAWING: GetDrawingReply;
  RESOLVE_WORDS: ResolveReply;
  STATUS: void;
  GET_STATUS: Status;
  CLEAR_MISSED_WORDS: ClearMissedWordsReply;
};

export type MessageResponse<M extends ExtensionMessage> = MessageResponses[M["type"]];
