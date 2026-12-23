// T4.4: toolbar selection on the fake page (docs/specs/02-skribbl-integration.md §6).
import type { BrushSize } from "@autosketch/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  canClearCanvas,
  clearCanvas,
  selectToolbar,
  ToolbarMissingError,
} from "../src/drawing/toolbar";
import { BRUSH_SIZES, SELECTORS } from "../src/skribbl/selectors";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

const RED = "rgb(230, 40, 30)";
let game: FakeGame;

afterEach(() => game.dispose());

function start(): FakeGame {
  game = createFakeGame({ toolbar: { tool: "fill", color: RED, size: 40 } });
  game.startMyTurn("cat", 80);
  return game;
}

/** The fake's log of events on toolbar controls, as "type target". */
const toolbarEvents = () =>
  game
    .getEvents()
    .filter((e) => /^(tool|color|size):/.test(e.target))
    .map((e) => `${e.type} ${e.target}${e.type === "pointerdown" ? ` button=${e.button}` : ""}`);

describe("selectToolbar", () => {
  it("selects brush, black and the size, one event each, the kind the game listens for", () => {
    start();
    selectToolbar(4);
    expect(game.getToolbar()).toEqual({ tool: "brush", color: "rgb(0, 0, 0)", size: 4 });
    expect(toolbarEvents()).toEqual([
      "click tool:0",
      "pointerdown color:1 button=0",
      "click size:0",
    ]);
  });

  it.each(BRUSH_SIZES.map((size, i) => [size, i] as const))(
    "size %i is preset %i",
    (size: BrushSize, index) => {
      start();
      selectToolbar(size);
      expect(game.getToolbar().size).toBe(size);
      expect(toolbarEvents().at(-1)).toBe(`click size:${index}`);
    },
  );

  it("finds black by its color, wherever it is in the palette", () => {
    start();
    const palette = document.querySelector(".colors");
    const black = document.querySelectorAll<HTMLElement>(SELECTORS.colors)[1];
    palette?.append(black as HTMLElement); // now last
    selectToolbar(10);
    expect(game.getToolbar().color).toBe("rgb(0, 0, 0)");
    expect(toolbarEvents()).toContain("pointerdown color:1 button=0"); // the fake keeps its index
  });

  it("touches nothing but the three controls: no canvas events, no keys", () => {
    start();
    selectToolbar(20);
    const other = game.getEvents().filter((e) => !/^(tool|color|size):/.test(e.target));
    expect(other).toEqual([]);
    expect(game.activePointer()).toBeNull();
    expect(game.getErrors()).toEqual([]);
  });

  it.each([
    ["brush", SELECTORS.tools, ["brush"]],
    ["black", `${SELECTORS.colors}[style*="rgb(0, 0, 0)"]`, ["black"]],
    ["size", SELECTORS.sizes, ["size"]],
  ] as const)(
    "throws, selecting nothing, when the %s control is missing",
    (_, selector, missing) => {
      start();
      for (const element of document.querySelectorAll(selector)) element.remove();
      expect(() => selectToolbar(4)).toThrow(ToolbarMissingError);
      try {
        selectToolbar(4);
      } catch (error) {
        expect((error as ToolbarMissingError).missing).toEqual(missing);
      }
      expect(toolbarEvents()).toEqual([]);
      expect(game.getToolbar()).toEqual({ tool: "fill", color: RED, size: 40 });
    },
  );

  it("names every missing control", () => {
    start();
    document.querySelector(SELECTORS.toolbar)?.remove();
    expect(() => selectToolbar(4)).toThrow("skribbl.io toolbar: no brush, black, size control");
  });
});

describe("clearCanvas (spec 02 §6a, T9.2)", () => {
  const pageEvents = () => game.getEvents().map((e) => `${e.type} ${e.target}`);

  it("presses the game's Clear with one click, and nothing else", () => {
    start();
    expect(canClearCanvas()).toBe(true);
    expect(pageEvents()).toEqual([]);
    expect(clearCanvas()).toBe(true);
    expect(game.getClears()).toHaveLength(1);
    expect(pageEvents()).toEqual(["click action:1"]);
  });

  it("does nothing when the page has no Clear control", () => {
    start();
    document.querySelectorAll(SELECTORS.actions)[1]?.remove(); // only Undo is left
    expect(canClearCanvas()).toBe(false);
    expect(clearCanvas()).toBe(false);
    expect(pageEvents()).toEqual([]);
  });
});
