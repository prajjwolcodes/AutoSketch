// Turn detection (docs/specs/02-skribbl-integration.md §2): tells the content script when it
// becomes your turn to draw and when that turn ends. It observes the page only between start()
// and stop(), i.e. while the switch is ON.
import { contain } from "../contain";
import { isDisplayed } from "./dom";
import { SELECTORS, TOOLBAR_HIDDEN_CLASS } from "./selectors";

/** Quiet time after the last observed mutation before re-checking for a turn (spec 02 §2). */
export const TURN_DEBOUNCE_MS = 50;

export type Turn = {
  /** The word to draw: `wordText`'s trimmed text. */
  word: string;
  /** When the detector saw the turn start (from `now`). With `word`, identifies the turn (spec 01). */
  startedAt: number;
  /** True when the turn was already under way when the detector started (switched ON mid-turn). */
  lateStart: boolean;
};

export type TurnDetectorOptions = {
  onTurnStarted(turn: Turn): void;
  /** Called with the same object `onTurnStarted` got. Not called by stop(). */
  onTurnEnded(turn: Turn): void;
  /** Default: the global `document`. */
  document?: Document;
  /** Clock for `startedAt`, in ms. Default `Date.now`. */
  now?: () => number;
  /**
   * Gets anything thrown in the observer and timer callbacks, including by `onTurnStarted` and
   * `onTurnEnded` (T6.1). Default: thrown, as usual.
   */
  onError?: (error: unknown) => void;
};

export type TurnDetector = {
  /** Start observing. A turn already under way is reported after the debounce, with `lateStart`. */
  start(): void;
  /** Stop observing: disconnect, cancel the pending check, forget the turn without `onTurnEnded`. */
  stop(): void;
  isRunning(): boolean;
  currentTurn(): Turn | null;
};

/** The word, if it is your turn to draw right now (all three conditions of spec 02 §2); else null. */
export function readDrawerWord(doc: Document = document): string | null {
  const wrapper = doc.querySelector(SELECTORS.wrapper);
  if (wrapper === null || wrapper.classList.contains(TOOLBAR_HIDDEN_CLASS)) return null;
  const gameRoot = doc.querySelector(SELECTORS.gameRoot);
  const wordText = doc.querySelector(SELECTORS.wordText);
  if (gameRoot === null || wordText === null) return null;
  // The word's text stays after the turn; only its display changes (spec 02 §2).
  if (!isDisplayed(gameRoot) || !isDisplayed(wordText)) return null;
  const word = wordText.textContent?.trim() ?? "";
  return word === "" ? null : word;
}

export function createTurnDetector({
  onTurnStarted,
  onTurnEnded,
  document: doc = document,
  now = Date.now,
  onError,
}: TurnDetectorOptions): TurnDetector {
  /** What the browser calls: observer and timer callbacks. */
  const guard = <A extends unknown[]>(fn: (...args: A) => void) =>
    onError === undefined ? fn : contain(fn, onError);
  let running = false;
  let turn: Turn | null = null;
  let wrapper: Element | null = null;
  /** Observes `wrapper` and `wordContainer`. */
  let observer: MutationObserver | null = null;
  /** Watches the document until `wrapper` and `wordContainer` exist. */
  let waiter: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** It was already your turn at start(), and that turn hasn't been reported or seen to end. */
  let underwayAtStart = false;

  function endTurn(): void {
    const ended = turn;
    turn = null;
    if (ended !== null) onTurnEnded(ended);
  }

  const check = guard((): void => {
    timer = undefined;
    const word = readDrawerWord(doc);
    const lateStart = underwayAtStart && word !== null;
    underwayAtStart = false;
    // No longer your turn, or (unexpectedly) a different word: that turn is over.
    if (turn !== null && word !== turn.word) endTurn();
    if (turn === null && word !== null) {
      turn = { word, startedAt: now(), lateStart };
      onTurnStarted(turn);
    }
  });

  function scheduleCheck(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(check, TURN_DEBOUNCE_MS);
  }

  const onMutations = guard((): void => {
    if (!running) return;
    // The game re-adds toolbar-hidden on every state change: end at once, no debounce, so drawing
    // can stop within 50 ms (FR4).
    if (wrapper?.classList.contains(TOOLBAR_HIDDEN_CLASS)) {
      underwayAtStart = false;
      endTurn();
    }
    scheduleCheck();
  });

  function attach(): boolean {
    const foundWrapper = doc.querySelector(SELECTORS.wrapper);
    const wordContainer = doc.querySelector(SELECTORS.wordContainer);
    if (foundWrapper === null || wordContainer === null) return false;
    wrapper = foundWrapper;
    observer = new MutationObserver(onMutations);
    observer.observe(wrapper, { attributes: true, attributeFilter: ["class"] });
    observer.observe(wordContainer, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["style"],
    });
    return true;
  }

  return {
    start() {
      if (running) return;
      running = true;
      underwayAtStart = readDrawerWord(doc) !== null;
      if (!attach()) {
        waiter = new MutationObserver(
          guard(() => {
            if (!attach()) return;
            waiter?.disconnect();
            waiter = null;
            scheduleCheck();
          }),
        );
        waiter.observe(doc, { childList: true, subtree: true });
      }
      scheduleCheck();
    },
    stop() {
      if (!running) return;
      running = false;
      observer?.disconnect();
      waiter?.disconnect();
      observer = waiter = wrapper = null;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      turn = null;
      underwayAtStart = false;
    },
    isRunning: () => running,
    currentTurn: () => turn,
  };
}
