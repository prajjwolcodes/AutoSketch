// The drawing driver (docs/specs/03-drawing-engine.md §5, T4.5): plays a DrawPlan on the game's
// canvas as synthetic pointer events (spec 02 §3–§4) and stops as soon as its signal aborts.
import { MIN_MOVE_GAP_MS, type BrushSize, type DrawPlan, type Point } from "@autosketch/shared";
import { SYNTHETIC_POINTER_ID } from "../skribbl/pointer-shim";
import { selectToolbar, ToolbarMissingError, type ToolbarControl } from "./toolbar";

export type DrawOptions = {
  /** The game's canvas (`SELECTORS.canvas`). */
  canvas: HTMLCanvasElement;
  /**
   * Aborting stops the drawing at once: a stroke in progress gets its `pointerup` first, so the game
   * releases our pointer (spec 02 §7). The reason comes back in the result.
   */
  signal: AbortSignal;
  /** The brush preset to select before the first stroke. */
  size: BrushSize;
  /** Checked before each stroke (spec 03 §5); the drawing stops if it returns false. Default: true. */
  stillMyTurn?: () => boolean;
  /** Called after each stroke with points drawn so far ÷ all points, ending at 1. */
  onProgress?: (progress: number) => void;
  /** Clock in ms. Default `performance.now`. */
  now?: () => number;
};

export type DrawResult = {
  outcome: "done" | "aborted" | "not-my-turn" | "toolbar-missing";
  /** `signal.reason`, for "aborted". */
  reason?: unknown;
  /** For "toolbar-missing": the controls not found. Nothing was drawn. */
  missing?: ToolbarControl[];
  /** Points sent so far: each pointerdown and each pointermove counts one. */
  pointsDrawn: number;
  totalPoints: number;
  /** The tab was hidden at some point, so timers ran slowly (about 1/s) for a while (spec 03 §5). */
  wasHidden: boolean;
};

/**
 * Selects brush, black and `size`, then draws each stroke: pointerdown at its first point, a
 * pointermove per further point after its `gapMs`, pointerup at its last point, then its
 * `pauseMs` (except after the last stroke). Waits follow one timeline from the start, so a late
 * timer doesn't delay everything after it; moves are never less than `MIN_MOVE_GAP_MS` apart.
 */
export async function drawPlan(plan: DrawPlan, options: DrawOptions): Promise<DrawResult> {
  const { canvas, signal, size, stillMyTurn = () => true, onProgress } = options;
  const now = options.now ?? (() => performance.now());
  const doc = canvas.ownerDocument;
  const totalPoints = plan.strokes.reduce((sum, stroke) => sum + stroke.length, 0);
  let pointsDrawn = 0;
  let wasHidden = doc.hidden;
  const onVisibilityChange = () => {
    if (doc.hidden) wasHidden = true;
  };
  const result = (outcome: DrawResult["outcome"], extra: Partial<DrawResult> = {}): DrawResult => ({
    outcome,
    pointsDrawn,
    totalPoints,
    wasHidden,
    ...extra,
  });
  const aborted = () => result("aborted", { reason: signal.reason });

  if (signal.aborted) return aborted();
  try {
    selectToolbar(size, doc);
  } catch (error) {
    if (error instanceof ToolbarMissingError)
      return result("toolbar-missing", { missing: error.missing });
    throw error;
  }

  doc.addEventListener("visibilitychange", onVisibilityChange);
  try {
    let target = now();
    let lastMoveAt = -Infinity;
    for (const [i, stroke] of plan.strokes.entries()) {
      const [first, ...rest] = stroke;
      if (first === undefined) continue;
      if (signal.aborted) return aborted();
      if (!stillMyTurn()) return result("not-my-turn");

      const rect = canvas.getBoundingClientRect(); // per stroke: the page can scroll or resize
      const send = (type: string, point: Point) =>
        canvas.dispatchEvent(pointerEvent(type, point, canvas, rect));
      send("pointerdown", first);
      pointsDrawn += 1;
      let last = first;
      let down = true;
      const release = () => {
        if (!down) return;
        down = false;
        send("pointerup", last);
      };
      // An abort releases our pointer inside abort() itself, not a microtask later. The game tracks
      // one pointer at a time, so when the user's own press aborts the drawing (spec 02 §7), the
      // game is free again before that press reaches it, and it starts the user's stroke.
      signal.addEventListener("abort", release, { once: true });
      try {
        for (const [j, point] of rest.entries()) {
          target += plan.gapMs[i]?.[j] ?? MIN_MOVE_GAP_MS;
          await waitUntil(Math.max(target, lastMoveAt + MIN_MOVE_GAP_MS), now, signal);
          if (signal.aborted) {
            release(); // in case it aborted before the listener was added
            return aborted();
          }
          send("pointermove", point);
          lastMoveAt = now();
          pointsDrawn += 1;
          last = point;
        }
      } finally {
        signal.removeEventListener("abort", release);
      }
      release();
      onProgress?.(pointsDrawn / totalPoints);

      if (i < plan.strokes.length - 1) {
        target += plan.pauseMs[i] ?? 0; // when running late, the pause shrinks to catch up
        await waitUntil(target, now, signal);
      }
    }
    return result("done");
  } finally {
    doc.removeEventListener("visibilitychange", onVisibilityChange);
  }
}

/** Spec 02 §4's template, at the client position that maps to canvas pixel `point` (§3). */
function pointerEvent(type: string, point: Point, canvas: HTMLCanvasElement, rect: DOMRect) {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerId: SYNTHETIC_POINTER_ID,
    pointerType: "mouse",
    isPrimary: true,
    button: type === "pointermove" ? -1 : 0,
    buttons: type === "pointerup" ? 0 : 1,
    clientX: rect.left + ((point.x + 0.5) / canvas.width) * rect.width,
    clientY: rect.top + ((point.y + 0.5) / canvas.height) * rect.height,
    pressure: type === "pointerup" ? 0 : 0.5,
  });
}

/** Resolves once `now()` reaches `target` (timers can fire a little early), or at once on abort. */
async function waitUntil(target: number, now: () => number, signal: AbortSignal): Promise<void> {
  while (!signal.aborted && now() < target) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, target - now());
      signal.addEventListener("abort", done, { once: true });
    });
  }
}
