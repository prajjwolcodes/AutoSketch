// The content script's state machine (docs/specs/01-architecture.md, T4.6): follows the master
// switch, and on each of your turns gets a drawing from the background, waits the start delay, plans
// it to fit the time left and draws it. Everything it does to the page happens between switchOn and
// switchOff; while OFF it only listens for settings changes.
import {
  DEFAULT_SETTINGS,
  fitStrokes,
  isBlankCanvas,
  LATE_START_MIN_SECONDS,
  parseClockSeconds,
  planSchedule,
  resolveBrush,
  type AbortReason,
  type GetDrawingReply,
  type Settings,
  type Status,
} from "@autosketch/shared";
import { contain, describeError } from "../contain";
import { drawPlan } from "../drawing/driver";
import { SELECTORS } from "../skribbl/selectors";
import { createSelfCheck, SKRIBBL_CHANGED_STATUS } from "../skribbl/self-check";
import { createTurnDetector, readDrawerWord, type Turn } from "../skribbl/turn-detector";

export type ControllerOptions = {
  /** Ask the background for a drawing (GET_DRAWING). May reject: that counts as an error reply. */
  getDrawing(word: string): Promise<GetDrawingReply>;
  /** Tell the background the current status (STATUS). Fire and forget. */
  reportStatus(status: Status): void;
  readSettings(): Promise<Settings>;
  /** Calls `listener` with the new settings after every change; returns an unsubscribe function. */
  watchSettings(listener: (settings: Settings) => void): () => void;
  /** Default: the global `document`. */
  document?: Document;
  /** Clock in ms for the turn detector, self-check and driver. Default `performance.now()`. */
  now?: () => number;
  /** Uniform source in [0, 1) for the start delay and the natural speed. Default `Math.random`. */
  random?: () => number;
};

export type Controller = {
  /** Watch the settings, then read them; draws from the next turn on if the switch is ON. */
  start(): Promise<void>;
  /** Stop everything at once (the content script is going away). Reports nothing. */
  stop(): void;
};

/** The turn being handled, from `onTurnStarted` to `onTurnEnded`. */
type ActiveTurn = {
  turn: Turn;
  abort: AbortController;
  /** Still fetching, waiting the start delay or drawing: the turn's end aborts it. */
  working: boolean;
};

/**
 * Creates the turn detector and the self-check (the self-check's "page load" is this call, spec 02
 * §8), and nothing else until `start()`.
 */
export function createController(options: ControllerOptions): Controller {
  const { getDrawing, reportStatus, readSettings, watchSettings } = options;
  const doc = options.document ?? document;
  const now = options.now ?? (() => performance.now());
  const random = options.random ?? Math.random;

  /** The newest settings: read or changed before the switch can be ON. */
  let settings: Readonly<Settings> = DEFAULT_SETTINGS;
  let enabled = false;
  let stopped = false;
  let unwatch: (() => void) | null = null;
  let active: ActiveTurn | null = null;
  /** The self-check's error is showing: other statuses wait in `lastStatus` until it recovers. */
  let broken = false;
  let lastStatus: Status = { kind: "idle" };

  function show(status: Status): void {
    lastStatus = status;
    if (!broken) reportStatus(status);
  }

  /**
   * T6.1 / PRD NFR2: anything thrown in code the browser calls (observers, timers, listeners)
   * ends up here, never on the page. The turn's work stops (our pointer is released), since its
   * state is unknown; the error shows until the turn ends, and only once, however often it repeats.
   */
  function fail(error: unknown): void {
    const current = active;
    if (current !== null && current.working) {
      current.working = false;
      current.abort.abort(error); // the driver then returns "aborted"; nothing else reports
    }
    const message = `AutoSketch hit an error: ${describeError(error)}`;
    if (lastStatus.kind === "error" && lastStatus.message === message) return;
    show({ kind: "error", message });
  }

  const detector = createTurnDetector({
    document: doc,
    now,
    onError: fail,
    // The detector always ends a turn before it starts the next one.
    onTurnStarted(turn) {
      const current: ActiveTurn = { turn, abort: new AbortController(), working: false };
      active = current;
      // PRD NFR2: nothing may break the page; an unexpected error ends the turn with its status.
      playTurn(current).catch((error: unknown) => {
        if (!current.abort.signal.aborted) fail(error);
      });
    },
    onTurnEnded(turn) {
      const ended = active;
      if (ended === null || ended.turn !== turn) return;
      active = null;
      const { working } = ended;
      ended.abort.abort("turn-ended" satisfies AbortReason);
      // A turn cut short stays "Stopped (turn ended)" until the next one; the other ends (done,
      // no-match, no-time, late-start, error) give way to waiting.
      if (working) show({ kind: "aborted", reason: "turn-ended" });
      else if (lastStatus.kind !== "aborted") show({ kind: "idle" });
    },
  });

  const selfCheck = createSelfCheck({
    document: doc,
    now,
    onError: fail,
    onBroken() {
      broken = true;
      reportStatus(SKRIBBL_CHANGED_STATUS);
    },
    onRecovered() {
      broken = false;
      reportStatus(lastStatus);
    },
  });

  /**
   * Spec 02 §7 / FR18: a real (trusted) press on the canvas while this turn's work is under way
   * (fetching, start delay or drawing; spec 01 "userDrew from any active state") stops it. Capture
   * phase on the document, so it runs before the game's own listener on the canvas: the driver
   * releases our pointer inside abort(), and the game then takes the user's press as their stroke.
   */
  const onPointerDown = contain((event: Event): void => {
    const current = active;
    if (!event.isTrusted || !settings.stopWhenUserDraws || current === null || !current.working) {
      return;
    }
    if (event.target === null || event.target !== findCanvas()) return;
    current.working = false;
    current.abort.abort("user-drew" satisfies AbortReason);
    show({ kind: "aborted", reason: "user-drew" });
  }, fail);

  function switchOn(): void {
    enabled = true;
    broken = false;
    show({ kind: "idle" });
    detector.start();
    selfCheck.start();
    doc.addEventListener("pointerdown", onPointerDown, true);
  }

  function switchOff(): void {
    enabled = false;
    detector.stop();
    selfCheck.stop();
    doc.removeEventListener("pointerdown", onPointerDown, true);
    broken = false;
    if (active !== null) {
      active.abort.abort("switched-off" satisfies AbortReason);
      active = null;
    }
    show({ kind: "off" });
  }

  function apply(next: Settings): void {
    if (stopped) return;
    settings = next;
    if (next.enabled && !enabled) switchOn();
    else if (!next.enabled && enabled) switchOff();
  }

  /** Spec 01 "Switched ON mid-turn": the canvas is pure white and the clock shows ≥ 10 s. */
  function lateStartAllowed(): boolean {
    const canvas = findCanvas();
    const seconds = parseClockSeconds(doc.querySelector(SELECTORS.clock)?.textContent);
    if (canvas === null || seconds === null || seconds < LATE_START_MIN_SECONDS) return false;
    try {
      const context = canvas.getContext("2d");
      if (context === null) return false;
      const { width, height } = canvas;
      return isBlankCanvas(context.getImageData(0, 0, width, height).data, width, height);
    } catch {
      return false; // pixels that can't be read count as not blank
    }
  }

  function findCanvas(): HTMLCanvasElement | null {
    const canvas = doc.querySelector(SELECTORS.canvas);
    return canvas !== null && canvas.tagName === "CANVAS" ? (canvas as HTMLCanvasElement) : null;
  }

  async function playTurn(current: ActiveTurn): Promise<void> {
    const { turn, abort } = current;
    const { signal } = abort;
    const { word } = turn;
    /** Report only while this turn is still the one being handled. */
    const report = (status: Status): void => {
      if (!signal.aborted) show(status);
    };
    const finish = (status: Status): void => {
      current.working = false;
      report(status);
    };

    if (turn.lateStart && !lateStartAllowed()) return finish({ kind: "late-start" });

    current.working = true;
    report({ kind: "fetching", word });
    let reply: GetDrawingReply;
    try {
      reply = await getDrawing(word);
    } catch (error) {
      reply = { error: `AutoSketch couldn't get a drawing: ${describeError(error)}` };
    }
    if (signal.aborted) return;
    if ("error" in reply) return finish({ kind: "error", message: reply.error });
    if (!reply.matched) return finish({ kind: "no-match", word });

    report({ kind: "drawing", word, progress: 0 });
    const [minDelay, maxDelay] = settings.startDelayMs;
    await sleep(minDelay + random() * (maxDelay - minDelay), signal);
    if (signal.aborted) return;

    // Read after the wait, so a change made during it counts.
    const { speed, brush } = settings;
    const canvas = findCanvas();
    if (canvas === null) return finish(SKRIBBL_CHANGED_STATUS);
    // Planned after the delay, so the clock reading is the time actually left.
    const secondsLeft = parseClockSeconds(doc.querySelector(SELECTORS.clock)?.textContent) ?? 0;
    const strokes = fitStrokes(reply.drawing, canvas.width, canvas.height);
    const plan = planSchedule(strokes, { secondsLeft, speed, random });
    if (plan.strokes.length === 0) return finish({ kind: "no-time", word });

    const result = await drawPlan(plan, {
      canvas,
      signal,
      size: resolveBrush(brush, canvas.width),
      stillMyTurn: () => readDrawerWord(doc) === word,
      onProgress: (progress) => report({ kind: "drawing", word, progress }),
      now,
    });
    switch (result.outcome) {
      case "done":
        return finish({ kind: "done", word });
      case "toolbar-missing":
        return finish(SKRIBBL_CHANGED_STATUS);
      case "not-my-turn":
        // The turn ended between strokes, before the detector said so.
        return finish({ kind: "aborted", reason: "turn-ended" });
      case "aborted":
        return; // whoever aborted reports the status
    }
  }

  return {
    async start() {
      if (stopped || unwatch !== null) return;
      // Watch first, so a change made while reading isn't missed; a change wins over the read.
      let changed = false;
      unwatch = watchSettings(
        contain((next: Settings) => {
          changed = true;
          apply(next);
        }, fail),
      );
      // If the read fails, this rejects and the switch stays OFF: nothing runs on the page.
      const initial = await readSettings();
      if (!changed) contain(apply, fail)(initial);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      unwatch?.();
      unwatch = null;
      detector.stop();
      selfCheck.stop();
      doc.removeEventListener("pointerdown", onPointerDown, true);
      active?.abort.abort("switched-off" satisfies AbortReason);
      active = null;
      enabled = false;
    },
  };
}

/** Resolves after `ms`, or as soon as `signal` aborts. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
