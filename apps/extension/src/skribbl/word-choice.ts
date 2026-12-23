// The word-choice highlight (docs/specs/07-word-choice.md §3–4): while you choose your word, the
// offered words AutoSketch can draw get a green outline and a pencil badge. It only reads the words
// and sets one data attribute on each drawable one, plus one <style>; it never clicks or dispatches
// anything, and never changes the words' text. It observes the page only between start() and stop(),
// i.e. while the switch is ON.
import type { ResolveReply } from "@autosketch/shared";
import { contain } from "../contain";
import { isDisplayed } from "./dom";
import { SELECTORS, TOOLBAR_HIDDEN_CLASS } from "./selectors";

/** Quiet time after the last observed mutation before looking for a choice, as for turns. */
export const WORD_CHOICE_DEBOUNCE_MS = 50;
/** On each drawable offered word: `"quickdraw"` or `"icons"`, the answer's source (spec 07 §4). */
export const MARK_ATTRIBUTE = "data-autosketch-drawable";
/** The one stylesheet the highlight adds to the page, while at least one word is marked. */
export const STYLE_ID = "autosketch-word-choice";

/** Badge green (spec 05 §3). */
const GREEN = "#22c55e";
/** A white pencil, drawn for AutoSketch, on the badge. */
const PENCIL = encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' " +
    "stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'>" +
    "<path d='M4 20l1.2-4.8L15.5 4.9a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L8.8 18.8z'/>" +
    "<path d='M13.5 7l3.5 3.5'/></svg>",
);

/** Spec 07 §4's stylesheet, built from `SELECTORS.wordChoice` so no selector is written twice. */
export const MARK_CSS = `${SELECTORS.wordChoice}[${MARK_ATTRIBUTE}] {
  position: relative;
  border-color: ${GREEN} !important;
  box-shadow: 0 0 0 .12em ${GREEN};
}
${SELECTORS.wordChoice}[${MARK_ATTRIBUTE}]::after {
  content: "";
  position: absolute;
  top: -.45em;
  right: -.45em;
  width: .9em;
  height: .9em;
  border-radius: 50%;
  background: ${GREEN} url("data:image/svg+xml,${PENCIL}") center / 70% no-repeat;
  pointer-events: none;
}`;

/** The words on offer, in DOM order, and when this choice was first seen. */
export type Choice = { words: string[]; seenAt: number };

export type WordChoiceOptions = {
  /** Ask the background which words are drawable (RESOLVE_WORDS). May reject: nothing is marked. */
  resolveWords(words: string[]): Promise<ResolveReply>;
  /** Default: the global `document`. */
  document?: Document;
  /** Clock for `seenAt`, in ms. Default `Date.now`. */
  now?: () => number;
  /** Gets anything thrown in the observer, timer and reply callbacks (T6.1). Default: thrown. */
  onError?: (error: unknown) => void;
};

export type WordChoiceWatcher = {
  /** Start observing; a choice already showing is found after the debounce. */
  start(): void;
  /** Stop observing and take every mark and the stylesheet off the page at once. */
  stop(): void;
  isRunning(): boolean;
  currentChoice(): Choice | null;
};

/**
 * What the choose phase shows right now (spec 07 §3): the offered words' elements, "combination"
 * when 1–3 hold but some word is hidden (Combination mode), or null when no choice is showing.
 */
export function readWordChoice(doc: Document = document): HTMLElement[] | "combination" | null {
  const gameRoot = doc.querySelector(SELECTORS.gameRoot);
  const wrapper = doc.querySelector(SELECTORS.wrapper);
  const box = doc.querySelector(SELECTORS.wordChoices);
  if (gameRoot === null || wrapper === null || box === null) return null;
  if (!isDisplayed(gameRoot) || !wrapper.classList.contains(TOOLBAR_HIDDEN_CLASS)) return null;
  if (!isDisplayed(box)) return null;
  const words = Array.from(doc.querySelectorAll<HTMLElement>(SELECTORS.wordChoice));
  if (words.length === 0) return null;
  return words.every(isDisplayed) ? words : "combination";
}

type Showing = Choice & { elements: HTMLElement[] };

export function createWordChoiceWatcher({
  resolveWords,
  document: doc = document,
  now = Date.now,
  onError,
}: WordChoiceOptions): WordChoiceWatcher {
  const guard = <A extends unknown[]>(fn: (...args: A) => void) =>
    onError === undefined ? fn : contain(fn, onError);
  let running = false;
  let choice: Showing | null = null;
  const marked = new Set<HTMLElement>();
  let style: HTMLStyleElement | null = null;
  let observer: MutationObserver | null = null;
  let waiter: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function unmark(): void {
    for (const element of marked) element.removeAttribute(MARK_ATTRIBUTE);
    marked.clear();
    style?.remove();
    style = null;
  }

  function endChoice(): void {
    choice = null;
    unmark();
  }

  /** The same choice: the same elements, in the same order, with the same words. */
  function stillShowing(current: Showing, elements: HTMLElement[]): boolean {
    return (
      elements.length === current.elements.length &&
      elements.every(
        (element, i) => element === current.elements[i] && wordOf(element) === current.words[i],
      )
    );
  }

  function mark(current: Showing, reply: ResolveReply): void {
    if (!running || choice !== current || "error" in reply) return;
    for (const { word, drawable, source } of reply.results) {
      if (!drawable || source === null) continue;
      current.elements.forEach((element, i) => {
        if (current.words[i] !== word) return;
        element.setAttribute(MARK_ATTRIBUTE, source);
        marked.add(element);
      });
    }
    if (marked.size > 0 && style === null) {
      style = doc.createElement("style");
      style.id = STYLE_ID;
      style.textContent = MARK_CSS;
      (doc.head ?? doc.documentElement).append(style);
    }
  }

  /** Ends the current choice at once if it isn't showing any more; returns what is showing. */
  function endIfGone(): HTMLElement[] | "combination" | null {
    const showing = readWordChoice(doc);
    if (choice !== null && (!Array.isArray(showing) || !stillShowing(choice, showing))) endChoice();
    return showing;
  }

  const check = guard((): void => {
    timer = undefined;
    const showing = endIfGone();
    if (!Array.isArray(showing) || choice !== null) return;
    const current: Showing = { words: showing.map(wordOf), seenAt: now(), elements: showing };
    choice = current;
    const distinct = [...new Set(current.words)].filter((word) => word !== "");
    if (distinct.length === 0) return;
    resolveWords(distinct).then(
      guard((reply: ResolveReply) => mark(current, reply)),
      () => {}, // no background to answer: nothing is marked; the next choice asks again
    );
  });

  const onMutations = guard((): void => {
    if (!running) return;
    // The pick, the turn's start or a new overlay state: the marks go at once, not after the debounce.
    endIfGone();
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(check, WORD_CHOICE_DEBOUNCE_MS);
  });

  function attach(): boolean {
    const wrapper = doc.querySelector(SELECTORS.wrapper);
    const box = doc.querySelector(SELECTORS.wordChoices);
    if (wrapper === null || box === null) return false;
    observer = new MutationObserver(onMutations);
    observer.observe(wrapper, { attributes: true, attributeFilter: ["class"] });
    observer.observe(box, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    return true;
  }

  return {
    start() {
      if (running) return;
      running = true;
      if (!attach()) {
        waiter = new MutationObserver(
          guard(() => {
            if (!attach()) return;
            waiter?.disconnect();
            waiter = null;
            onMutations();
          }),
        );
        waiter.observe(doc, { childList: true, subtree: true });
      }
      timer = setTimeout(check, WORD_CHOICE_DEBOUNCE_MS);
    },
    stop() {
      if (!running) return;
      running = false;
      observer?.disconnect();
      waiter?.disconnect();
      observer = waiter = null;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      endChoice();
    },
    isRunning: () => running,
    currentChoice: () => (choice === null ? null : { words: choice.words, seenAt: choice.seenAt }),
  };
}

function wordOf(element: Element): string {
  return element.textContent?.trim() ?? "";
}
