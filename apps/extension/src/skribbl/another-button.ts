// The "Draw another" button in the game's bar (docs/specs/05-extension-ui.md §5, T9.2). It is in
// the page only while the controller offers it. A shadow root keeps the page's styles out of it and
// ours out of the page, and its place is absolute, so nothing of the game's moves.
import { LATE_START_MIN_SECONDS } from "@autosketch/shared";
import { contain } from "../contain";
import { SELECTORS } from "./selectors";

export const ANOTHER_BUTTON_ID = "autosketch-draw-another";

export type AnotherButtonState =
  /** A press draws another picture. */
  | "ready"
  /** The word has one drawing. */
  | "only-one"
  /** Pressed with too little time left to clear and draw again. */
  | "no-time";

export const ANOTHER_BUTTON_LOOKS: Record<AnotherButtonState, { text: string; title: string }> = {
  ready: {
    text: "Draw another",
    title: "Clears the canvas and draws a different picture of your word",
  },
  "only-one": {
    text: "No other drawing",
    title: "AutoSketch has only one picture of this word",
  },
  "no-time": {
    text: "Not enough time",
    title: `Less than ${LATE_START_MIN_SECONDS} seconds left`,
  },
};

/** Left of the settings gear, which is 48 px wide (spec 02 §6a). White on these greens is 5:1 and up. */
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
}
button {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 6px;
  background: #15803d;
  color: #fff;
  font: 700 14px/1 Nunito, system-ui, sans-serif;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}
button:hover {
  background: #166534;
}
button:focus-visible {
  outline: 2px solid #15803d;
  outline-offset: 2px;
}
button[aria-disabled="true"] {
  background: #6b7280;
  cursor: default;
}
button[aria-disabled="true"] svg {
  display: none;
}
`;
/** A round arrow, 24 × 24. */
const ARROW = ["M20 11a8 8 0 1 0-2.3 6.3", "M20 4v7h-7"];

export type AnotherButton = {
  /** Adds the button, or changes the one there. Nothing if the page has no game bar. */
  show(state: AnotherButtonState): void;
  hide(): void;
};

export function createAnotherButton(options: {
  document: Document;
  /** A real press while "ready", by mouse or keyboard. */
  onPress(): void;
  /** Gets anything `onPress` throws (T6.1). */
  onError(error: unknown): void;
}): AnotherButton {
  const { document: doc } = options;
  let host: HTMLElement | null = null;
  let button: HTMLButtonElement | null = null;
  let label: HTMLElement | null = null;
  let shown: AnotherButtonState = "ready";

  function build(): HTMLElement {
    host = doc.createElement("div");
    host.id = ANOTHER_BUTTON_ID;
    const root = host.attachShadow({ mode: "open" });
    const style = doc.createElement("style");
    style.textContent = STYLE;
    button = doc.createElement("button");
    button.type = "button";
    label = doc.createElement("span");
    button.append(arrow(doc), label);
    // The focus stays where it is, usually the chat box, so typing goes on. That is also why the
    // button is never `disabled`: a press on a disabled one tells nobody, and takes the focus.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    // Only the user's own press: the page's scripts can reach the button, but not make trusted clicks.
    button.addEventListener(
      "click",
      contain((event: Event) => {
        if (event.isTrusted && shown === "ready") options.onPress();
      }, options.onError),
    );
    root.append(style, button);
    return host;
  }

  return {
    show(state) {
      const bar = doc.querySelector(SELECTORS.gameBar);
      if (bar === null) return;
      const element = host ?? build();
      const { text, title } = ANOTHER_BUTTON_LOOKS[state];
      shown = state;
      if (label !== null) label.textContent = text;
      if (button !== null) {
        button.title = title;
        button.setAttribute("aria-disabled", String(state !== "ready"));
      }
      if (element.parentElement !== bar) bar.append(element);
    },
    hide() {
      host?.remove();
      host = button = label = null;
    },
  };
}

function arrow(doc: Document): SVGElement {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  const attributes = {
    width: "16",
    height: "16",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2.6",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  };
  for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value);
  for (const d of ARROW) {
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
