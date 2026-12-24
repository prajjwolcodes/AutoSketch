// The note about images on its own (docs/specs/09-image-fallback.md §1–2, T10.3). When it says what is
// in controller.test.ts; its size on a real page is in e2e/image-drop.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import spec from "../../../docs/specs/09-image-fallback.md?raw";
import {
  createImageNote,
  HELD_ATTRIBUTE,
  HELD_STYLE_ID,
  IMAGE_NOTE_ID,
  IMAGE_NOTE_TEXTS,
  type ImageNote,
  type ImageNoteState,
} from "../src/skribbl/image-note";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";
import { sendClick } from "./fixtures/user-input";

const STATES = Object.keys(IMAGE_NOTE_TEXTS) as ImageNoteState[];

let game: FakeGame;
let onAnswer: ReturnType<typeof vi.fn<(yes: boolean) => void>>;
let onError: ReturnType<typeof vi.fn<(error: unknown) => void>>;
let note: ImageNote;

beforeEach(() => {
  game = createFakeGame();
  onAnswer = vi.fn<(yes: boolean) => void>();
  onError = vi.fn<(error: unknown) => void>();
  note = createImageNote({ document, onAnswer, onError });
});

afterEach(() => {
  note.hide();
  game.dispose();
  vi.unstubAllGlobals();
});

const host = () => document.getElementById(IMAGE_NOTE_ID);
const inNote = <T extends Element>(selector: string) =>
  Array.from(host()!.shadowRoot!.querySelectorAll<T>(selector));
/** The two lines as they are shown. */
const lines = () => Array.from(inNote("[role=status]")[0]!.children).map((e) => e.textContent);
const buttons = () => inNote<HTMLButtonElement>("button");
const button = (label: string) => buttons().find((b) => b.textContent === label)!;
const page = () => [document.head.innerHTML, document.body.innerHTML];

describe("createImageNote", () => {
  it("adds nothing until it is shown, and leaves nothing behind", () => {
    const before = page();
    note.hide(); // never shown
    expect(page()).toEqual(before);
    note.show("offer");
    note.hold(true);
    expect(page()).not.toEqual(before);
    note.hide();
    expect(page()).toEqual(before);
  });

  it("is one element in the game's bar, everything else in its shadow root", () => {
    note.show("ask");
    expect(host()!.parentElement).toBe(document.querySelector("#game-bar"));
    expect(host()!.outerHTML).toBe(`<div id="${IMAGE_NOTE_ID}"></div>`);
    note.show("offer");
    expect(document.querySelectorAll(`#${IMAGE_NOTE_ID}`)).toHaveLength(1);
  });

  it("says spec 09 §1's texts, in the same element", () => {
    const table = spec.slice(spec.indexOf("**What the note says**"), spec.indexOf("## 2."));
    const texts = [...table.matchAll(/^\| (?!When|-)[^|]+ \| ([^|]+) \|$/gm)].map(
      ([, text]) => text,
    );
    expect(texts).toEqual(
      STATES.map((state) => {
        const [first, second] = IMAGE_NOTE_TEXTS[state];
        if (state === "ask") return `${first} with the buttons Yes and No`;
        return second === "" ? first : `${first} / ${second}`;
      }),
    );
    note.show("offer");
    const element = host();
    for (const state of STATES) {
      note.show(state);
      expect(host()).toBe(element);
      expect(lines()).toEqual([...IMAGE_NOTE_TEXTS[state]]);
    }
  });

  it("on a Mac, pasting is ⌘V", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    note.show("only-a-link");
    expect(lines()[1]).toBe("Copy the image instead, then press ⌘V");
  });

  it("never takes a click, except on its buttons", () => {
    note.show("ask");
    expect(getComputedStyle(host()!).pointerEvents).toBe("none");
    expect(buttons().map((b) => getComputedStyle(b).pointerEvents)).toEqual(["auto", "auto"]);
  });

  it("without the game's bar there is no note, until there is one", () => {
    const bar = document.querySelector("#game-bar")!;
    const parent = bar.parentElement!;
    bar.remove();
    note.show("offer");
    expect(host()).toBeNull();
    parent.prepend(bar);
    note.show("tracing");
    expect(host()!.parentElement).toBe(bar);

    // The game builds its bar anew.
    bar.remove();
    note.show("no-lines");
    expect(host()).toBeNull();
    const newBar = bar.cloneNode() as Element;
    parent.prepend(newBar);
    note.show("offer");
    expect(host()!.parentElement).toBe(newBar);
    expect(lines()).toEqual([...IMAGE_NOTE_TEXTS.offer]);
  });
});

describe("the question", () => {
  it("has two buttons, and only the question has them", () => {
    for (const state of STATES) {
      note.show(state);
      expect(buttons().map((b) => b.textContent)).toEqual(state === "ask" ? ["Yes", "No"] : []);
    }
  });

  it("only a real press counts, not a click made by the page's scripts", () => {
    note.show("ask");
    for (const label of ["Yes", "No"]) {
      sendClick(button(label), { trusted: false });
      button(label).click();
    }
    expect(onAnswer).not.toHaveBeenCalled();
    sendClick(button("Yes"));
    sendClick(button("No"));
    expect(onAnswer.mock.calls).toEqual([[true], [false]]);
  });

  it("a mouse press doesn't take the focus from the chat box", () => {
    note.show("ask");
    for (const b of buttons()) {
      const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      b.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
    }
  });

  it("an error in the answer goes to onError, not to the page", () => {
    const error = new Error("boom");
    onAnswer.mockImplementation(() => {
      throw error;
    });
    note.show("ask");
    sendClick(button("Yes"));
    expect(onError.mock.calls).toEqual([[error]]);
  });
});

describe("while an image is held over the page", () => {
  const style = () => document.getElementById(HELD_STYLE_ID);

  it("says where to drop it and outlines the canvas; then all is as before", () => {
    note.show("ask");
    const before = page();
    note.hold(true);
    expect(lines()).toEqual([...IMAGE_NOTE_TEXTS.held]);
    expect(buttons()).toEqual([]);
    expect(game.canvas.hasAttribute(HELD_ATTRIBUTE)).toBe(true);
    // Inside its edge, and nothing moves.
    const { outlineStyle, outlineOffset, borderStyle } = getComputedStyle(game.canvas);
    expect([outlineStyle, outlineOffset, borderStyle]).toEqual(["solid", "-4px", ""]);

    note.hold(false);
    expect(page()).toEqual(before);
    expect(lines()).toEqual([...IMAGE_NOTE_TEXTS.ask]);
    expect(buttons()).toHaveLength(2);
  });

  it("what it has to say meanwhile comes afterwards", () => {
    note.show("offer");
    note.hold(true);
    note.show("another");
    expect(lines()).toEqual([...IMAGE_NOTE_TEXTS.held]);
    note.hold(false);
    expect(lines()).toEqual([...IMAGE_NOTE_TEXTS.another]);
  });

  it("held again and again, there is one outline; hiding the note ends it", () => {
    note.show("offer");
    note.hold(true);
    note.hold(true);
    expect(document.querySelectorAll(`#${HELD_STYLE_ID}`)).toHaveLength(1);
    note.hide();
    expect(style()).toBeNull();
    expect(game.canvas.hasAttribute(HELD_ATTRIBUTE)).toBe(false);
    note.show("offer"); // the next offer: nothing is held any more
    expect(lines()).toEqual([...IMAGE_NOTE_TEXTS.offer]);
  });

  it("without a canvas there is just the text", () => {
    game.canvas.remove();
    note.show("offer");
    note.hold(true);
    expect(style()).toBeNull();
    expect(lines()).toEqual([...IMAGE_NOTE_TEXTS.held]);
  });
});
