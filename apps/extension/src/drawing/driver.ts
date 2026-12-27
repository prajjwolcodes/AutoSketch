// The drawing driver (docs/specs/03-drawing-engine.md §5, T4.5): plays a DrawPlan on the game's
// canvas as synthetic pointer events (spec 02 §3–§4) and stops as soon as its signal aborts. A rich
// drawing's plan also says what to choose for each stroke, and has fills (docs/specs/11-scene-recipes.md
// §10).
import {
  mayFill,
  MIN_MOVE_GAP_MS,
  type BrushSize,
  type DrawPlan,
  type Point,
  type ScenePlan,
} from "@autosketch/shared";
import { readCanvas } from "../skribbl/canvas-pixels";
import { SYNTHETIC_POINTER_ID } from "../skribbl/pointer-shim";
import {
  createSceneToolbar,
  selectToolbar,
  ToolbarMissingError,
  type ToolbarControl,
} from "./toolbar";

export type DrawOptions = {
  /** The game's canvas (`SELECTORS.canvas`). */
  canvas: HTMLCanvasElement;
  /**
   * Aborting stops the drawing at once: a stroke in progress gets its `pointerup` first, so the game
   * releases our pointer (spec 02 §7). The reason comes back in the result.
   */
  signal: AbortSignal;
  /**
   * The brush preset to select before the first stroke; a rich drawing's strokes have their own, and
   * the toolbar goes back to this one at the end.
   */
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
  /** For "toolbar-missing": the controls not found. Nothing was drawn, but for part of a rich drawing. */
  missing?: ToolbarControl[];
  /** Points sent so far: each pointerdown and each pointermove counts one. */
  pointsDrawn: number;
  totalPoints: number;
  /** Of a rich drawing: the fills left out because the canvas isn't as they need it (spec 11 §5). */
  skippedFills?: number;
  /** The tab was hidden at some point, so timers ran slowly (about 1/s) for a while (spec 03 §5). */
  wasHidden: boolean;
};

/**
 * Selects brush, black and `size`, then draws each stroke: pointerdown at its first point, a
 * pointermove per further point after its `gapMs`, pointerup at its last point, then its
 * `pauseMs` (except after the last stroke). Waits follow one timeline from the start, so a late
 * timer doesn't delay everything after it; moves are never less than `MIN_MOVE_GAP_MS` apart.
 *
 * With `steps`, each stroke's colour and size are chosen first, and a fill is one press with the fill
 * tool, if the canvas as it is now is safe for it. Then, however the drawing ends, the toolbar goes back
 * to brush, black and `size`.
 */
export async function drawPlan(
  plan: DrawPlan | ScenePlan,
  options: DrawOptions,
): Promise<DrawResult> {
  const { canvas, signal, size, stillMyTurn = () => true, onProgress } = options;
  const now = options.now ?? (() => performance.now());
  const doc = canvas.ownerDocument;
  const steps = "steps" in plan ? plan.steps : null;
  const totalPoints = plan.strokes.reduce((sum, stroke) => sum + stroke.length, 0);
  let pointsDrawn = 0;
  /** With those of the fills that were left out: how far the drawing is. */
  let pointsDone = 0;
  let skippedFills = 0;
  let wasHidden = doc.hidden;
  const onVisibilityChange = () => {
    if (doc.hidden) wasHidden = true;
  };
  const result = (outcome: DrawResult["outcome"], extra: Partial<DrawResult> = {}): DrawResult => ({
    outcome,
    pointsDrawn,
    totalPoints,
    ...(steps === null ? {} : { skippedFills }),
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

  const toolbar = steps === null ? null : createSceneToolbar(size, doc);
  /** Releases our pointer, if it is down. */
  let release = () => {};
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    toolbar?.restore();
  };
  // An abort releases our pointer inside abort() itself, not a microtask later. The game tracks
  // one pointer at a time, so when the user's own press aborts the drawing (spec 02 §7), the
  // game is free again before that press reaches it, and it starts the user's stroke: with the
  // brush, in black, also in the middle of a rich drawing.
  const onAbort = () => {
    release();
    restore();
  };
  signal.addEventListener("abort", onAbort, { once: true });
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
      const step = steps?.[i];
      if (step?.tool === "fill") {
        const pixels = readCanvas(canvas);
        if (pixels === null || !mayFill(pixels, step)) skippedFills += 1;
        else {
          toolbar?.fill(step.colour, () => {
            send("pointerdown", first);
            send("pointerup", first);
          });
          pointsDrawn += 1;
        }
        pointsDone += 1;
      } else {
        if (step !== undefined) toolbar?.brush(step.colour, step.size ?? size);
        send("pointerdown", first);
        pointsDrawn += 1;
        let last = first;
        release = () => {
          release = () => {};
          send("pointerup", last);
        };
        for (const [j, point] of rest.entries()) {
          target += plan.gapMs[i]?.[j] ?? MIN_MOVE_GAP_MS;
          await waitUntil(Math.max(target, lastMoveAt + MIN_MOVE_GAP_MS), now, signal);
          if (signal.aborted) return aborted();
          send("pointermove", point);
          lastMoveAt = now();
          pointsDrawn += 1;
          last = point;
        }
        release();
        pointsDone += stroke.length;
      }
      onProgress?.(pointsDone / totalPoints);

      if (i < plan.strokes.length - 1) {
        target += plan.pauseMs[i] ?? 0; // when running late, the pause shrinks to catch up
        await waitUntil(target, now, signal);
      }
    }
    return result("done");
  } catch (error) {
    // Only a rich drawing still chooses anything by now: a control has gone from the page.
    if (!(error instanceof ToolbarMissingError)) throw error;
    return result("toolbar-missing", { missing: error.missing });
  } finally {
    onAbort(); // whatever is left to release or to choose again
    signal.removeEventListener("abort", onAbort);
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
