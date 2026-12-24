// What the popup says for each status (docs/specs/05-extension-ui.md §2, status texts).
import type { AbortReason, Status } from "@autosketch/shared";

export type StatusView = {
  text: string;
  /** 0–1 while drawing; null hides the progress bar. */
  progress: number | null;
};

const ABORT_REASONS: Record<AbortReason, string> = {
  "switched-off": "you switched it off",
  "user-drew": "you started drawing",
  "turn-ended": "turn ended",
};

/**
 * The status line. The switch wins over a stale status: OFF always reads "off". ON with nothing
 * reported yet (status `off`, e.g. switched on with no skribbl.io tab) reads like `idle`.
 */
export function describeStatus(
  status: Status,
  context: { enabled: boolean; skribblTabOpen: boolean },
): StatusView {
  const view = (text: string, progress: number | null = null): StatusView => ({ text, progress });
  if (!context.enabled) return view("AutoSketch is off");
  switch (status.kind) {
    case "off":
    case "idle":
      return view(context.skribblTabOpen ? "Waiting for your turn…" : "Open skribbl.io to start");
    case "fetching":
      return view(`Finding a drawing for '${status.word}'…`);
    case "drawing":
      return view(`Drawing '${status.word}'…`, Math.min(1, Math.max(0, status.progress)));
    case "done":
      return view(`Drew '${status.word}'`);
    case "no-match":
      // The note on the page offers it too (spec 09 §1).
      return view(
        `No drawing for '${status.word}'. Drop or paste an image on the skribbl.io page to draw it, or draw it yourself.`,
      );
    case "no-time":
      return view(`Not enough time to draw '${status.word}'`);
    case "late-start":
      return view("Turned on mid-turn, so I'll draw next turn");
    case "aborted":
      return view(`Stopped (${ABORT_REASONS[status.reason]})`);
    case "error":
      return view(status.message);
  }
}
