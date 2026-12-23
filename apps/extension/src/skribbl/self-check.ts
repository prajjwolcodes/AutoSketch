// Self-check (docs/specs/02-skribbl-integration.md §8): notices when skribbl.io's page no longer has
// the elements AutoSketch needs, so the popup can say so instead of the bot silently doing nothing.
// It looks at the page only between start() and stop(), i.e. while the switch is ON.
import type { Status } from "@autosketch/shared";
import { contain } from "../contain";
import { isDisplayed } from "./dom";
import { SELECTORS, type SelectorName } from "./selectors";

/** Every selector the bot depends on while you are in a room (spec 02 §8). */
export const REQUIRED_IN_ROOM = [
  "canvas",
  "wrapper",
  "wordContainer",
  "wordText",
  "clock",
  "tools",
  "colors",
  "sizes",
  "wordChoices",
] as const satisfies readonly SelectorName[];

/** `gameRoot` is always in the page (hidden on the home screen); the rest only matter in a room. */
export type RequiredElement = "gameRoot" | (typeof REQUIRED_IN_ROOM)[number];

/** How long something may be missing before the page counts as changed. */
export const SELF_CHECK_GRACE_MS = 5_000;
/** How often the page is checked while the switch is ON. */
export const SELF_CHECK_INTERVAL_MS = 1_000;

/** The status to show when the self-check fails (spec 02 §8). */
export const SKRIBBL_CHANGED_STATUS = {
  kind: "error",
  message: "skribbl.io changed — AutoSketch needs an update",
} as const satisfies Status;

/**
 * What is missing right now: `["gameRoot"]` if `#game` isn't in the page at all; otherwise, while
 * `#game` is displayed, the `REQUIRED_IN_ROOM` selectors that match nothing, in that order.
 */
export function findMissing(doc: Document = document): RequiredElement[] {
  const gameRoot = doc.querySelector(SELECTORS.gameRoot);
  if (gameRoot === null) return ["gameRoot"];
  if (!isDisplayed(gameRoot)) return [];
  return REQUIRED_IN_ROOM.filter((name) => doc.querySelector(SELECTORS[name]) === null);
}

export type SelfCheckOptions = {
  /** The page counts as changed (see `createSelfCheck`). Once per spell. */
  onBroken(missing: RequiredElement[]): void;
  /** After `onBroken`: nothing is missing any more, or you left the room. Not called by stop(). */
  onRecovered(): void;
  /** Default: the global `document`. */
  document?: Document;
  /** Clock in ms. Default `performance.now()`. */
  now?: () => number;
  /**
   * Gets anything thrown by the interval's check, including by `onBroken` and `onRecovered`
   * (T6.1). Default: thrown, as usual.
   */
  onError?: (error: unknown) => void;
};

export type SelfCheck = {
  /** Check now, then every `SELF_CHECK_INTERVAL_MS`. */
  start(): void;
  /** Stop checking and forget any missing or broken state, without `onRecovered`. */
  stop(): void;
  isRunning(): boolean;
  isBroken(): boolean;
};

/**
 * Create once, when the content script loads: that moment counts as page load. While running,
 * the page counts as changed when `#game` is missing 5 s or more after load, or when, in a room,
 * something in `REQUIRED_IN_ROOM` has been missing at every check for 5 s or more.
 */
export function createSelfCheck({
  onBroken,
  onRecovered,
  document: doc = document,
  now = () => performance.now(),
  onError,
}: SelfCheckOptions): SelfCheck {
  const loadedAt = now();
  let interval: ReturnType<typeof setInterval> | undefined;
  /** When a check first found something missing, in the current unbroken run of such checks. */
  let missingSince: number | null = null;
  let broken = false;

  function check(): void {
    const missing = findMissing(doc);
    if (missing.length === 0) {
      missingSince = null;
      if (broken) {
        broken = false;
        onRecovered();
      }
      return;
    }
    // Time-based rather than counting checks: background tabs can run timers much less often.
    const time = now();
    missingSince ??= time;
    // #game is in the page from the start, so its 5 s run from load, not from when we first looked.
    const since = missing.includes("gameRoot") ? loadedAt : missingSince;
    if (!broken && time - since >= SELF_CHECK_GRACE_MS) {
      broken = true;
      onBroken(missing);
    }
  }

  return {
    start() {
      if (interval !== undefined) return;
      check();
      interval = setInterval(
        onError === undefined ? check : contain(check, onError),
        SELF_CHECK_INTERVAL_MS,
      );
    },
    stop() {
      if (interval === undefined) return;
      clearInterval(interval);
      interval = undefined;
      missingSince = null;
      broken = false;
    },
    isRunning: () => interval !== undefined,
    isBroken: () => broken,
  };
}
