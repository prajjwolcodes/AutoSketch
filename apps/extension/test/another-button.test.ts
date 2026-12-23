// The "Draw another" button on its own (docs/specs/05-extension-ui.md §5, T9.2). What a press does
// is in controller.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import spec from "../../../docs/specs/05-extension-ui.md?raw";
import {
  ANOTHER_BUTTON_ID,
  ANOTHER_BUTTON_LOOKS,
  createAnotherButton,
  type AnotherButton,
} from "../src/skribbl/another-button";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

let game: FakeGame;
let onPress: ReturnType<typeof vi.fn<() => void>>;
let onError: ReturnType<typeof vi.fn<(error: unknown) => void>>;
let another: AnotherButton;

beforeEach(() => {
  game = createFakeGame();
  onPress = vi.fn<() => void>();
  onError = vi.fn<(error: unknown) => void>();
  another = createAnotherButton({ document, onPress, onError });
});

afterEach(() => game.dispose());

const host = () => document.getElementById(ANOTHER_BUTTON_ID);
const button = () => host()!.shadowRoot!.querySelector("button")!;

function click(trusted: boolean): void {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, composed: true });
  if (trusted) Object.defineProperty(event, "isTrusted", { value: true });
  button().dispatchEvent(event);
}

describe("createAnotherButton", () => {
  it("adds nothing until it is shown, and leaves nothing behind", () => {
    const before = document.body.innerHTML;
    expect(host()).toBeNull();
    another.hide(); // never shown
    another.show("ready");
    expect(document.querySelectorAll(`#${ANOTHER_BUTTON_ID}`)).toHaveLength(1);
    another.hide();
    expect(document.body.innerHTML).toBe(before);
  });

  it("is one element in the game's bar, everything else in its shadow root", () => {
    another.show("ready");
    expect(host()!.parentElement).toBe(document.querySelector("#game-bar"));
    expect(host()!.outerHTML).toBe(`<div id="${ANOTHER_BUTTON_ID}"></div>`);
    expect(document.querySelectorAll("style")).toHaveLength(1); // the fake page's own
    expect([...host()!.shadowRoot!.children].map((e) => e.tagName)).toEqual(["STYLE", "BUTTON"]);
  });

  it("shows spec 05 §5's text and tooltip in each state, in the same element", () => {
    const rows = [...spec.matchAll(/^\| [^|]+ \| "([^"]+)"[^|]* \| "([^"]+)" \|$/gm)];
    expect(rows.map(([, text, title]) => ({ text, title }))).toEqual(
      Object.values(ANOTHER_BUTTON_LOOKS),
    );
    another.show("ready");
    const element = host();
    for (const state of ["ready", "only-one", "no-time", "ready"] as const) {
      another.show(state);
      expect(host()).toBe(element);
      expect(button().textContent).toBe(ANOTHER_BUTTON_LOOKS[state].text);
      expect(button().title).toBe(ANOTHER_BUTTON_LOOKS[state].title);
      expect(button().getAttribute("aria-disabled")).toBe(String(state !== "ready"));
    }
  });

  it("is green with an arrow while it is ready, else grey without one", () => {
    const looks = (["ready", "only-one", "no-time", "ready"] as const).map((state) => {
      another.show(state);
      const arrow = button().querySelector("svg")!;
      return [getComputedStyle(button()).backgroundColor, getComputedStyle(arrow).display];
    });
    const [green, grey] = ["#15803d", "#6b7280"];
    expect(looks.map(([color]) => color)).toEqual([green, grey, grey, green]);
    expect(looks.map(([, display]) => display === "none")).toEqual([false, true, true, false]);
  });

  it("only a real press counts, not a click made by the page's scripts", () => {
    another.show("ready");
    click(false);
    button().click();
    expect(onPress).not.toHaveBeenCalled();
    click(true);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("a press does something only while it is ready", () => {
    for (const state of ["only-one", "no-time"] as const) {
      another.show(state);
      click(true);
    }
    expect(onPress).not.toHaveBeenCalled();
    another.show("ready");
    click(true);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("a mouse press doesn't take the focus from the chat box, in any state", () => {
    for (const state of ["ready", "only-one", "no-time"] as const) {
      another.show(state);
      expect(button().disabled).toBe(false); // the browser wouldn't tell a disabled one
      const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      button().dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
    }
  });

  it("an error in the press goes to onError, not to the page", () => {
    const error = new Error("boom");
    onPress.mockImplementation(() => {
      throw error;
    });
    another.show("ready");
    click(true);
    expect(onError.mock.calls).toEqual([[error]]);
  });

  it("without the game's bar there is no button, until there is one", () => {
    const bar = document.querySelector("#game-bar")!;
    const parent = bar.parentElement!;
    bar.remove();
    another.show("ready");
    expect(host()).toBeNull();
    parent.prepend(bar);
    another.show("ready");
    expect(host()!.parentElement).toBe(bar);
  });
});
