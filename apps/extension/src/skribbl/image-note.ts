// The note about images in the game's bar (docs/specs/09-image-fallback.md §1–2): what AutoSketch
// offers, what it is doing, and "Replace your drawing?" with its two buttons. It is in the page only
// while the controller offers to draw an image, in the place where "Draw another" goes otherwise and
// built the same way (another-button.ts).
import { contain } from "../contain";
import { SELECTORS } from "./selectors";

export const IMAGE_NOTE_ID = "autosketch-image-note";
/** On the game's canvas while an image is held over the page. */
export const HELD_ATTRIBUTE = "data-autosketch-drop";
/** The one stylesheet that goes with it. */
export const HELD_STYLE_ID = "autosketch-image-drop";

/** Spec 09 §1's table, in its order: the note's first and second line. */
export const IMAGE_NOTE_TEXTS = {
  offer: ["No drawing for this word", "Drop or paste an image to draw it"],
  held: ["Drop the image here", ""],
  tracing: ["Tracing your image…", ""],
  another: ["Drop or paste another image", "to replace this one"],
  /** With the buttons Yes and No. */
  ask: ["Replace your drawing?", ""],
  "not-an-image": ["Can't read that as an image", "Try a PNG, JPEG, WebP, GIF, BMP or SVG"],
  "too-big": ["That image is too big", "The limit is 20 MB, 50 megapixels"],
  "no-lines": ["Found no lines in that image", "Try a simpler one"],
  "only-a-link": ["Only a link came with it", "Copy the image instead, then press Ctrl+V"],
  "no-time": ["Not enough time", "to draw this image"],
  "clear-first": ["Clear the canvas first", "then drop or paste the image again"],
} as const satisfies Record<string, readonly [string, string]>;

export type ImageNoteState = keyof typeof IMAGE_NOTE_TEXTS;

/** Left of the settings gear, like "Draw another". The note itself never takes a click. */
const STYLE = `
:host {
  all: initial;
  position: absolute;
  top: 0;
  bottom: 0;
  right: 56px;
  display: flex;
  align-items: center;
  z-index: 1;
  pointer-events: none;
}
.note {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  padding: 5px 10px;
  border-radius: 6px;
  background: #1f2937;
  color: #fff;
  font: 600 12px/1.25 Nunito, system-ui, sans-serif;
  white-space: nowrap;
}
p {
  margin: 0;
}
b,
span {
  display: block;
}
b {
  font-weight: 800;
}
button {
  all: unset;
  box-sizing: border-box;
  height: 28px;
  min-width: 40px;
  padding: 0 10px;
  border-radius: 6px;
  background: #15803d;
  font-weight: 700;
  line-height: 28px;
  text-align: center;
  cursor: pointer;
  user-select: none;
  pointer-events: auto;
}
button:hover {
  background: #166534;
}
button + button {
  background: #4b5563;
}
button + button:hover {
  background: #374151;
}
button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 1px;
}
`;

/** Inside the canvas's edge, so that nothing moves. The green is the badge's (spec 05 §3). */
export const HELD_CSS = `[${HELD_ATTRIBUTE}] {
  outline: 4px solid #22c55e !important;
  outline-offset: -4px !important;
}`;

export type ImageNote = {
  /** What the note says from now on. Nothing is shown if the page has no game bar. */
  show(state: ImageNoteState): void;
  /**
   * An image is held over the page: the note says where to drop it, and the canvas gets an outline.
   * False: both go, and the note says again what it said before.
   */
  hold(held: boolean): void;
  /** Takes the note and the outline off the page. */
  hide(): void;
};

type Elements = {
  host: HTMLElement;
  box: HTMLElement;
  first: HTMLElement;
  second: HTMLElement;
  answers: HTMLElement[];
};

export function createImageNote(options: {
  document: Document;
  /** A real press of Yes (true) or No, by mouse or keyboard, while the note asks. */
  onAnswer(yes: boolean): void;
  /** Gets anything `onAnswer` throws (T6.1). */
  onError(error: unknown): void;
}): ImageNote {
  const { document: doc } = options;
  let elements: Elements | null = null;
  let state: ImageNoteState = "offer";
  let held = false;
  let outlined: Element | null = null;
  let style: HTMLStyleElement | null = null;

  function build(): Elements {
    const host = doc.createElement("div");
    host.id = IMAGE_NOTE_ID;
    const css = doc.createElement("style");
    css.textContent = STYLE;
    const box = doc.createElement("div");
    box.className = "note";
    // Screen readers say each new text of a status.
    const text = doc.createElement("p");
    text.setAttribute("role", "status");
    const first = doc.createElement("b");
    const second = doc.createElement("span");
    text.append(first, second);
    box.append(text);
    host.attachShadow({ mode: "open" }).append(css, box);
    return { host, box, first, second, answers: [answer("Yes", true), answer("No", false)] };
  }

  function answer(label: string, yes: boolean): HTMLElement {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    // As for "Draw another": the focus stays where it is, and the page's scripts can't press it.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener(
      "click",
      contain((event: Event) => {
        if (event.isTrusted) options.onAnswer(yes);
      }, options.onError),
    );
    return button;
  }

  function render(): void {
    const bar = doc.querySelector(SELECTORS.gameBar);
    if (bar === null) return;
    elements ??= build();
    const { host, box, first, second, answers } = elements;
    const says = held ? "held" : state;
    const [line1, line2] = IMAGE_NOTE_TEXTS[says];
    first.textContent = line1;
    second.textContent = forThisKeyboard(line2);
    for (const button of answers) button.remove();
    if (says === "ask") box.append(...answers);
    if (host.parentElement !== bar) bar.append(host);
  }

  function outline(on: boolean): void {
    outlined?.removeAttribute(HELD_ATTRIBUTE);
    style?.remove();
    outlined = style = null;
    const canvas = on ? doc.querySelector(SELECTORS.canvas) : null;
    if (canvas === null) return;
    outlined = canvas;
    canvas.setAttribute(HELD_ATTRIBUTE, "");
    style = doc.createElement("style");
    style.id = HELD_STYLE_ID;
    style.textContent = HELD_CSS;
    (doc.head ?? doc.documentElement).append(style);
  }

  return {
    show(next) {
      state = next;
      render();
    },
    hold(now) {
      held = now;
      outline(now);
      render();
    },
    hide() {
      held = false;
      outline(false);
      elements?.host.remove();
      elements = null;
    },
  };
}

/** Pasting is ⌘V on a Mac. */
const forThisKeyboard = (text: string) =>
  navigator.platform.startsWith("Mac") ? text.replace("Ctrl+V", "⌘V") : text;
