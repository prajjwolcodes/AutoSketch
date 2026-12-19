// Self-check (docs/specs/02-skribbl-integration.md §8): notices when skribbl.io's page no longer has
// the elements AutoSketch needs, so the popup can say so instead of the bot silently doing nothing.
// It looks at the page only between start() and stop(), i.e. while the switch is ON.
import type { Status } from "@autosketch/shared";
import { isDisplayed } from "./dom";
import { SELECTORS, type SelectorName } from "./selectors";

/** Elements that must exist while you are in a room (spec 02 §8). */
export const REQUIRED_IN_ROOM = [
  "canvas",
  "wrapper",
  "wordContainer",
] as const satisfies readonly SelectorName[];
export type RequiredElement = (typeof REQUIRED_IN_ROOM)[number];

/** How long something must stay missing, in a room, before the page counts as changed. */
export const SELF_CHECK_GRACE_MS = 5_000;
/** How often the page is checked while the switch is ON. */
export const SELF_CHECK_INTERVAL_MS = 1_000;

/** The status to show when the self-check fails (spec 02 §8). */
export const SKRIBBL_CHANGED_STATUS = {
  kind: "error",
  message: "skribbl.io changed — AutoSketch needs an update",
} as const satisfies Status;

/** The required elements missing right now, in `REQUIRED_IN_ROOM` order; [] unless in a room. */
export function findMissing(doc: Document = document): RequiredElement[] {
  const gameRoot = doc.querySelector(SELECTORS.gameRoot);
  if (gameRoot === null || !isDisplayed(gameRoot)) return [];
  return REQUIRED_IN_ROOM.filter((name) => doc.querySelector(SELECTORS[name]) === null);
}

export type SelfCheckOptions = {
  /** Something has been missing at every check for the grace period. Once per spell. */
  onBroken(missing: RequiredElement[]): void;
  /** After `onBroken`: nothing is missing any more, or you left the room. Not called by stop(). */
  onRecovered(): void;
  /** Default: the global `document`. */
  document?: Document;
  /** Clock in ms. Default `Date.now`. */
  now?: () => number;
};

export type SelfCheck = {
  /** Check now, then every `SELF_CHECK_INTERVAL_MS`. */
  start(): void;
  /** Stop checking and forget any missing or broken state, without `onRecovered`. */
  stop(): void;
  isRunning(): boolean;
  isBroken(): boolean;
};

export function createSelfCheck({
  onBroken,
  onRecovered,
  document: doc = document,
  now = Date.now,
}: SelfCheckOptions): SelfCheck {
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
    if (!broken && time - missingSince >= SELF_CHECK_GRACE_MS) {
      broken = true;
      onBroken(missing);
    }
  }

  return {
    start() {
      if (interval !== undefined) return;
      check();
      interval = setInterval(check, SELF_CHECK_INTERVAL_MS);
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
