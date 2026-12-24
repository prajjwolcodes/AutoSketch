// The content script's state machine (docs/specs/01-architecture.md, T4.6): follows the master
// switch, and on each of your turns gets a drawing from the background, waits the start delay, plans
// it to fit the time left and draws it. A Combination-mode word gets one drawing per part, drawn side
// by side (docs/specs/07-word-choice.md §6). Once it draws, "Draw another" can clear the canvas and
// draw a different picture (spec 01 "Draw another", T9.2). For a word with no drawing it can draw an
// image of yours instead (docs/specs/09-image-fallback.md, T10.3). While you choose a word, the
// drawable ones are highlighted (spec 07 §3). Everything it does to the page happens between switchOn
// and switchOff; while OFF it only listens for settings changes.
import {
  DEFAULT_SETTINGS,
  fitSideBySide,
  fitStrokes,
  IMAGE_MARGIN_RATIO,
  isBlankCanvas,
  LATE_START_MIN_SECONDS,
  NEAR_WHITE,
  parseClockSeconds,
  planSchedule,
  resolveBrush,
  splitCombination,
  traceImage,
  type AbortReason,
  type DrawPlan,
  type GetDrawingReply,
  type Point,
  type ResolveReply,
  type QDDrawing,
  type Settings,
  type Status,
  type Stroke,
} from "@autosketch/shared";
import { contain, describeError } from "../contain";
import { drawPlan } from "../drawing/driver";
import { canClearCanvas, clearCanvas } from "../drawing/toolbar";
import { readImage } from "../image/read-image";
import { createAnotherButton } from "../skribbl/another-button";
import { createImageDrop } from "../skribbl/image-drop";
import { createImageNote, type ImageNoteState } from "../skribbl/image-note";
import { COMBINATION_JOINER, SELECTORS } from "../skribbl/selectors";
import { createSelfCheck, SKRIBBL_CHANGED_STATUS } from "../skribbl/self-check";
import { createTurnDetector, readDrawerWord, type Turn } from "../skribbl/turn-detector";
import { createWordChoiceWatcher } from "../skribbl/word-choice";

/** A press of "Draw another" this soon after the last one is ignored: a double click is one press. */
export const ANOTHER_MIN_GAP_MS = 1_000;

export type ControllerOptions = {
  /**
   * Ask the background for a drawing (GET_DRAWING); `another`: a different one than the word got
   * last. May reject: that counts as an error reply.
   */
  getDrawing(word: string, options?: { another: true }): Promise<GetDrawingReply>;
  /** Ask the background which offered words are drawable (RESOLVE_WORDS). May reject. */
  resolveWords(words: string[]): Promise<ResolveReply>;
  /** Tell the background the current status (STATUS). Fire and forget. */
  reportStatus(status: Status): void;
  readSettings(): Promise<Settings>;
  /** Calls `listener` with the new settings after every change; returns an unsubscribe function. */
  watchSettings(listener: (settings: Settings) => void): () => void;
  /** Calls `listener` when the "draw-another" shortcut is pressed in this tab; returns an unsubscribe function. */
  onDrawAnother(listener: () => void): () => void;
  /** Makes a dropped or pasted image's small copy. Default: the real one; test pages can't read images. */
  readImage?: typeof readImage;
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

/** One drawing of a turn: the first, one more after a press of "Draw another", or an image's. */
type Run = {
  abort: AbortController;
  /** Still fetching, waiting the start delay or drawing: the turn's end aborts it. */
  working: boolean;
};

/** "Draw another", from the first drawing's start (spec 01). */
type Offer = {
  /** What to ask the background for: the word, or a Combination word's two parts. */
  words: string[];
  /** Some of `words` has another drawing, and there was time for one at the last press. */
  ready: boolean;
  /** When the last press was accepted. */
  pressedAt: number;
  /** A press still waiting for its drawing. It becomes the turn's run once it has one. */
  next: Run | null;
};

/** "Drop or paste an image", from the moment it is clear that the word has no drawing (spec 09 §1). */
type ImageOffer = {
  /** The newest image, being read or traced. It becomes the turn's run once it is drawn. */
  next: Run | null;
  /** The lines of an image that waits for the answer to "Replace your drawing?". */
  asked: Stroke[] | null;
  /** An image was drawn this turn, whole or in part. */
  drawn: boolean;
};

/** The turn being handled, from `onTurnStarted` to `onTurnEnded`. */
type ActiveTurn = {
  turn: Turn;
  /** The drawing under way, or the last one. */
  run: Run;
  offer: Offer | null;
  image: ImageOffer | null;
  /** The user pressed on the canvas this turn, since AutoSketch last found it blank or cleared it. */
  userDrew: boolean;
};

/** The drawings for a turn's word or parts, or the status that says why there are none. */
type Found =
  | {
      drawings: QDDrawing[];
      /** How many drawings there are to choose from: the most any of the words has. */
      choices: number;
    }
  | Status;

const newRun = (): Run => ({ abort: new AbortController(), working: false });

/**
 * Creates the turn detector and the self-check (the self-check's "page load" is this call, spec 02
 * §8), and nothing else until `start()`.
 */
export function createController(options: ControllerOptions): Controller {
  const { getDrawing, reportStatus, readSettings, watchSettings } = options;
  const doc = options.document ?? document;
  const now = options.now ?? (() => performance.now());
  const random = options.random ?? Math.random;
  const makeSmallCopy = options.readImage ?? readImage;

  /** The newest settings: read or changed before the switch can be ON. */
  let settings: Readonly<Settings> = DEFAULT_SETTINGS;
  let enabled = false;
  let stopped = false;
  let unwatch: (() => void) | null = null;
  let stopListening: (() => void) | null = null;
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
   * ends up here, never on the page. The turn's work stops (our pointer is released) and "Draw
   * another" goes away, since its state is unknown; the error shows until the turn ends, and only
   * once, however often it repeats.
   */
  function fail(error: unknown): void {
    // The driver then returns "aborted"; nothing else reports.
    if (active !== null) stopTurn(active, error);
    const message = `AutoSketch hit an error: ${describeError(error)}`;
    if (lastStatus.kind === "error" && lastStatus.message === message) return;
    show({ kind: "error", message });
  }

  /** Stops all of the turn's work, a waiting press or image too, and takes both offers away. */
  function stopTurn(current: ActiveTurn, reason: unknown): void {
    withdrawAnother(current);
    withdrawImage(current);
    current.run.working = false;
    current.run.abort.abort(reason);
  }

  const button = createAnotherButton({ document: doc, onPress: pressAnother, onError: fail });
  const note = createImageNote({ document: doc, onAnswer: answerImage, onError: fail });
  const imageDrop = createImageDrop({
    document: doc,
    onImage: takeImage,
    onNoImage: refuseImage,
    onHold: note.hold,
    onError: fail,
  });

  const detector = createTurnDetector({
    document: doc,
    now,
    onError: fail,
    // The detector always ends a turn before it starts the next one.
    onTurnStarted(turn) {
      const current: ActiveTurn = {
        turn,
        run: newRun(),
        offer: null,
        image: null,
        userDrew: false,
      };
      active = current;
      const { signal } = current.run.abort;
      // PRD NFR2: nothing may break the page; an unexpected error ends the turn with its status.
      playTurn(current).catch((error: unknown) => {
        if (!signal.aborted) fail(error);
      });
    },
    onTurnEnded(turn) {
      const ended = active;
      if (ended === null || ended.turn !== turn) return;
      active = null;
      const { working } = ended.run;
      stopTurn(ended, "turn-ended" satisfies AbortReason);
      // A turn cut short stays "Stopped (turn ended)" until the next one; the other ends (done,
      // no-match, no-time, late-start, error) give way to waiting.
      if (working) show({ kind: "aborted", reason: "turn-ended" });
      else if (lastStatus.kind !== "aborted") show({ kind: "idle" });
    },
  });

  // Spec 07 §3: its outcomes never change the status; only a thrown error reaches `fail`.
  const wordChoice = createWordChoiceWatcher({
    resolveWords: (words) => options.resolveWords(words),
    document: doc,
    now,
    onError: fail,
  });

  const selfCheck = createSelfCheck({
    document: doc,
    now,
    onError: fail,
    onBroken() {
      broken = true;
      if (active !== null) {
        withdrawAnother(active);
        withdrawImage(active);
      }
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
   * A "Draw another" still waiting for its drawing is dropped too: it would clear that stroke. So is
   * an image still being read or traced.
   */
  const onPointerDown = contain((event: PointerEvent): void => {
    const current = active;
    if (!event.isTrusted || current === null) return;
    if (event.target === null || event.target !== findCanvas()) return;
    if (event.button === 0) current.userDrew = true;
    if (!settings.stopWhenUserDraws) return;
    dropPress(current, "user-drew" satisfies AbortReason);
    if (current.image?.next) setImageAside(current.image);
    if (!current.run.working) return;
    current.run.working = false;
    current.run.abort.abort("user-drew" satisfies AbortReason);
    show({ kind: "aborted", reason: "user-drew" });
  }, fail);

  function switchOn(): void {
    enabled = true;
    broken = false;
    show({ kind: "idle" });
    detector.start();
    wordChoice.start();
    selfCheck.start();
    doc.addEventListener("pointerdown", onPointerDown, true);
    stopListening = options.onDrawAnother(contain(pressAnother, fail));
  }

  /** Everything switchOn started, and the turn's work. */
  function leavePage(): void {
    enabled = false;
    detector.stop();
    wordChoice.stop();
    selfCheck.stop();
    doc.removeEventListener("pointerdown", onPointerDown, true);
    stopListening?.();
    stopListening = null;
    if (active !== null) stopTurn(active, "switched-off" satisfies AbortReason);
    active = null;
  }

  function switchOff(): void {
    leavePage();
    broken = false;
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
    if (canvas === null || secondsLeft() < LATE_START_MIN_SECONDS) return false;
    return isBlank(canvas, 255) === true; // pixels that can't be read count as not blank
  }

  /** Whole seconds on the game's clock; 0 if it can't be read. */
  function secondsLeft(): number {
    return parseClockSeconds(doc.querySelector(SELECTORS.clock)?.textContent) ?? 0;
  }

  function findCanvas(): HTMLCanvasElement | null {
    const canvas = doc.querySelector(SELECTORS.canvas);
    return canvas !== null && canvas.tagName === "CANVAS" ? (canvas as HTMLCanvasElement) : null;
  }

  /** GET_DRAWING for one word. A rejection (no background to answer) becomes an error reply. */
  async function ask(word: string, another: boolean): Promise<GetDrawingReply> {
    try {
      return await (another ? getDrawing(word, { another }) : getDrawing(word));
    } catch (error) {
      return { error: `AutoSketch couldn't get a drawing: ${describeError(error)}` };
    }
  }

  /** A drawing for each of `words`, asked for together: the turn's word, or its two parts. */
  async function findDrawings(turnWord: string, words: string[], another: boolean): Promise<Found> {
    const replies = await Promise.all(words.map((word) => ask(word, another)));
    // A part with no drawing decides the turn, whatever the other part's answer; then errors.
    const drawings: QDDrawing[] = [];
    let choices = 0;
    let failure: string | null = null;
    for (const reply of replies) {
      if ("error" in reply) failure ??= reply.error;
      else if (!reply.matched) return { kind: "no-match", word: turnWord };
      else {
        drawings.push(reply.drawing);
        choices = Math.max(choices, reply.choices);
      }
    }
    return failure === null ? { drawings, choices } : { kind: "error", message: failure };
  }

  /** Shows a run's status, but only while that run is still the one that counts. */
  function report({ abort }: Run, status: Status): void {
    if (!abort.signal.aborted) show(status);
  }

  /** The run's last status: from here on the turn's end doesn't cut anything short. */
  function finish(run: Run, status: Status): void {
    run.working = false;
    report(run, status);
  }

  async function playTurn(current: ActiveTurn): Promise<void> {
    const { turn, run } = current;
    const { signal } = run.abort;
    const { word } = turn;

    if (turn.lateStart && !lateStartAllowed()) return finish(run, { kind: "late-start" });

    run.working = true;
    report(run, { kind: "fetching", word });
    // Spec 07 §6: a Combination word asks for each of its two parts, together.
    const parts = splitCombination(word, COMBINATION_JOINER);
    if (parts === "malformed") return offerImage(current);
    const words = parts === null ? [word] : [parts.first, parts.second];
    const found = await findDrawings(word, words, false);
    if (signal.aborted) return;
    if ("kind" in found) {
      return found.kind === "no-match" ? offerImage(current) : finish(run, found);
    }

    report(run, { kind: "drawing", word, progress: 0 });
    const [minDelay, maxDelay] = settings.startDelayMs;
    await sleep(minDelay + random() * (maxDelay - minDelay), signal);
    if (signal.aborted) return;

    const canvas = findCanvas();
    if (canvas === null) return skribblChanged(current);
    // Planned after the delay, so the clock reading is the time actually left.
    const plan = planStrokes(fitDrawings(found.drawings, canvas.width, canvas.height));
    if (plan.strokes.length === 0) return finish(run, { kind: "no-time", word });
    offerAnother(current, words, found.choices);
    await draw(current, plan, canvas);
  }

  /** The strokes made to fit the time left, with the settings as they are now. */
  function planStrokes(strokes: Point[][]): DrawPlan {
    return planSchedule(strokes, { secondsLeft: secondsLeft(), speed: settings.speed, random });
  }

  /** `run` takes the place of the drawing under way, if any, which stops without a status. */
  function takeOver(current: ActiveTurn, run: Run): void {
    // The driver releases our pointer inside abort(): a stroke under way would outlive a clear.
    current.run.working = false;
    current.run.abort.abort("another");
    current.run = run;
    run.working = true;
  }

  /** Draws the plan as the turn's current run, and reports how it goes. */
  async function draw(current: ActiveTurn, plan: DrawPlan, canvas: HTMLCanvasElement) {
    const { run } = current;
    const { word } = current.turn;
    const result = await drawPlan(plan, {
      canvas,
      signal: run.abort.signal,
      size: resolveBrush(settings.brush, canvas.width),
      stillMyTurn: () => readDrawerWord(doc) === word,
      onProgress: (progress) => report(run, { kind: "drawing", word, progress }),
      now,
    });
    switch (result.outcome) {
      case "done":
        return finish(run, { kind: "done", word });
      case "toolbar-missing":
        return run.abort.signal.aborted ? undefined : skribblChanged(current);
      case "not-my-turn":
        // The turn ended between strokes, before the detector said so.
        return finish(run, { kind: "aborted", reason: "turn-ended" });
      case "aborted":
        return; // whoever aborted reports the status
    }
  }

  /** The page isn't as spec 02 says: nothing more is drawn this turn. */
  function skribblChanged(current: ActiveTurn): void {
    stopTurn(current, "skribbl.io changed");
    show(SKRIBBL_CHANGED_STATUS);
  }

  /** Offers "Draw another" until the turn ends (spec 01), if the page has a Clear control. */
  function offerAnother(current: ActiveTurn, words: string[], choices: number): void {
    if (!canClearCanvas(doc)) return;
    const ready = choices > 1;
    current.offer = { words, ready, pressedAt: -Infinity, next: null };
    button.show(ready ? "ready" : "only-one");
  }

  function withdrawAnother(current: ActiveTurn): void {
    dropPress(current, "withdrawn");
    current.offer = null;
    button.hide();
  }

  /** Forgets a press that still waits for its drawing: its answer will be ignored. */
  function dropPress({ offer }: ActiveTurn, reason: unknown): void {
    offer?.next?.abort.abort(reason);
    if (offer !== null) offer.next = null;
  }

  /** The button or the shortcut (spec 01 "Draw another"). */
  function pressAnother(): void {
    const current = active;
    const offer = current?.offer ?? null;
    if (current === null || offer === null || !offer.ready || offer.next !== null) return;
    if (now() - offer.pressedAt < ANOTHER_MIN_GAP_MS) return;
    offer.pressedAt = now();
    if (secondsLeft() < LATE_START_MIN_SECONDS) return noTimeForAnother(offer);
    const run = newRun();
    offer.next = run;
    drawAnother(current, offer, run).catch((error: unknown) => {
      if (!run.abort.signal.aborted) fail(error);
    });
  }

  /** Nothing is cleared, and there is only less time later on. */
  function noTimeForAnother(offer: Offer): void {
    offer.ready = false;
    button.show("no-time");
  }

  async function drawAnother(current: ActiveTurn, offer: Offer, run: Run): Promise<void> {
    const { word } = current.turn;
    const found = await findDrawings(word, offer.words, true);
    // Dropped meanwhile: the turn ended, the switch went OFF, or the user started to draw.
    if (run.abort.signal.aborted) return;
    offer.next = null;
    if (readDrawerWord(doc) !== word) return; // the turn is over; the detector is about to say so
    if ("kind" in found) return show(found); // the canvas stays as it is, and so does the offer

    // Planned before the canvas is cleared, so that it isn't cleared for nothing.
    const canvas = findCanvas();
    if (canvas === null) return skribblChanged(current);
    const plan = planStrokes(fitDrawings(found.drawings, canvas.width, canvas.height));
    if (plan.strokes.length === 0) return noTimeForAnother(offer);

    takeOver(current, run);
    // Pixels that can't be read say nothing: the game's own Clear can be trusted then.
    if (!clearCanvas(doc) || isBlank(canvas, NEAR_WHITE) === false) return skribblChanged(current);
    report(run, { kind: "drawing", word, progress: 0 });
    await draw(current, plan, canvas);
  }

  /** The word has no drawing: until the turn ends, the user can give it an image (spec 09 §1). */
  function offerImage(current: ActiveTurn): void {
    finish(current.run, { kind: "no-match", word: current.turn.word });
    if (broken) return;
    current.image = { next: null, asked: null, drawn: false };
    imageDrop.start();
    note.show("offer");
  }

  function withdrawImage(current: ActiveTurn): void {
    current.image?.next?.abort.abort("withdrawn");
    current.image = null;
    imageDrop.stop();
    note.hide();
  }

  /** The newest image is not drawn, or not yet. `why`: what the note says; by default, the offer. */
  function setImageAside(image: ImageOffer, why?: ImageNoteState): void {
    image.next?.abort.abort("set aside");
    image.next = null;
    image.asked = null;
    note.show(why ?? (image.drawn ? "another" : "offer"));
  }

  /** Something other than an image was dropped. Like an image, it takes the place of the last one. */
  function refuseImage(why: ImageNoteState): void {
    const image = active?.image ?? null;
    if (image !== null) setImageAside(image, why);
  }

  /** An image was dropped or pasted (spec 09 §6). A drawing under way goes on until it is ready. */
  function takeImage(file: File): void {
    const { imageDetail } = settings; // a later change counts for the next image
    startImage(async (current, image, run) => {
      note.show("tracing");
      const raster = await makeSmallCopy(file, imageDetail);
      if (run.abort.signal.aborted) return;
      if (typeof raster === "string") return setImageAside(image, raster);
      const lines = traceImage(raster, imageDetail);
      if (lines.length === 0) return setImageAside(image, "no-lines");
      await placeImage(current, image, run, lines);
    });
  }

  /** Yes or No to "Replace your drawing?". */
  function answerImage(yes: boolean): void {
    const image = active?.image ?? null;
    const lines = image?.asked ?? null;
    if (image === null || lines === null) return;
    if (yes) return startImage((...newest) => placeImage(...newest, lines, true));
    setImageAside(image);
  }

  /** Runs `work` for the newest image, which takes the place of one still being read or asked about. */
  function startImage(
    work: (current: ActiveTurn, image: ImageOffer, run: Run) => Promise<void>,
  ): void {
    const current = active;
    const image = current?.image ?? null;
    if (current === null || image === null) return;
    image.next?.abort.abort("newer image");
    image.asked = null;
    const run = newRun();
    image.next = run;
    work(current, image, run).catch((error: unknown) => {
      if (!run.abort.signal.aborted) fail(error);
    });
  }

  /**
   * Spec 09 §6 from step 2: plans the image's lines and looks at the canvas; nothing is touched
   * before it is clear that they get drawn. `agreed`: the user said that their own drawing may go.
   */
  async function placeImage(
    current: ActiveTurn,
    image: ImageOffer,
    run: Run,
    lines: Stroke[],
    agreed = false,
  ): Promise<void> {
    const { word } = current.turn;
    if (readDrawerWord(doc) !== word) return; // the turn is over; the detector is about to say so
    const canvas = findCanvas();
    if (canvas === null) return skribblChanged(current);
    const { width, height } = canvas;
    const plan = planStrokes(fitStrokes({ strokes: lines }, width, height, IMAGE_MARGIN_RATIO));
    if (plan.strokes.length === 0) return setImageAside(image, "no-time");

    // Pixels that can't be read say nothing: then the canvas is blank until someone draws on it.
    const everyPixel = { samples: width * height };
    const blank = isBlank(canvas, NEAR_WHITE, everyPixel) ?? !(current.userDrew || image.drawn);
    if (!blank) {
      if (secondsLeft() < LATE_START_MIN_SECONDS) return setImageAside(image, "no-time");
      if (!canClearCanvas(doc)) return setImageAside(image, "clear-first");
      const onlyOurs = image.drawn && !current.userDrew;
      if (!onlyOurs && !agreed) {
        setImageAside(image, "ask");
        image.asked = lines;
        return;
      }
    }

    image.next = null;
    takeOver(current, run);
    if (!blank && (!clearCanvas(doc) || isBlank(canvas, NEAR_WHITE, everyPixel) === false)) {
      return skribblChanged(current);
    }
    current.userDrew = false;
    image.drawn = true;
    note.show("another");
    report(run, { kind: "drawing", word, progress: 0 });
    await draw(current, plan, canvas);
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
      leavePage();
    },
  };
}

/** One drawing fitted to the canvas, or a Combination turn's two side by side (spec 03 §2a). */
function fitDrawings(drawings: readonly QDDrawing[], width: number, height: number): Point[][] {
  const [first, second] = drawings;
  if (first === undefined) return [];
  return second === undefined
    ? fitStrokes(first, width, height)
    : fitSideBySide(first, second, width, height);
}

/**
 * Whether the canvas is all white (`isBlankCanvas`; `whiteFrom` is the lowest channel value that
 * counts); null if its pixels can't be read.
 */
function isBlank(
  canvas: HTMLCanvasElement,
  whiteFrom: number,
  options: { samples?: number } = {},
): boolean | null {
  try {
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d")?.getImageData(0, 0, width, height).data;
    if (pixels === undefined) return null;
    return isBlankCanvas(pixels, width, height, { ...options, whiteFrom });
  } catch {
    return null;
  }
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
