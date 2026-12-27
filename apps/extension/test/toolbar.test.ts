// T4.4: toolbar selection on the fake page (docs/specs/02-skribbl-integration.md §6), and a rich
// drawing's (spec 11 §10, T11.6).
import { COLOUR_NAMES, COLOURS, type BrushSize, type SceneStep } from "@autosketch/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  canClearCanvas,
  clearCanvas,
  createSceneToolbar,
  hasSceneControls,
  selectToolbar,
  ToolbarMissingError,
} from "../src/drawing/toolbar";
import { BRUSH_SIZES, SELECTORS } from "../src/skribbl/selectors";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

const RED = "rgb(239, 19, 11)";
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

describe("createSceneToolbar", () => {
  function scene() {
    start();
    selectToolbar(10);
    const from = toolbarEvents().length;
    return { toolbar: createSceneToolbar(10), events: () => toolbarEvents().slice(from) };
  }

  it("finds every one of the palette's colours by its computed color", () => {
    const { toolbar } = scene();
    for (const name of [...COLOUR_NAMES].reverse()) {
      toolbar.brush(name, 10);
      expect(game.getToolbar()).toEqual({
        tool: "brush",
        color: `rgb(${COLOURS[name].join(", ")})`,
        size: 10,
      });
    }
  });

  it("chooses only what isn't chosen yet", () => {
    const { toolbar, events } = scene();
    toolbar.brush("Black", 10);
    expect(events()).toEqual([]);
    toolbar.brush("Red", 10);
    toolbar.brush("Red", 4);
    toolbar.brush("Red", 4);
    expect(events()).toEqual(["pointerdown color:4 button=0", "click size:0"]);
  });

  it("fills with the fill tool and the colour, and has the brush again right after", () => {
    const { toolbar, events } = scene();
    const pressed: unknown[] = [];
    toolbar.fill("Red", () => pressed.push(game.getToolbar()));
    expect(pressed).toEqual([{ tool: "fill", color: RED, size: 10 }]);
    expect(events()).toEqual(["pointerdown color:4 button=0", "click tool:1", "click tool:0"]);
    expect(() =>
      toolbar.fill("Red", () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(game.getToolbar().tool).toBe("brush");
  });

  it("restores brush, black and the size, as far as they are there", () => {
    const { toolbar } = scene();
    toolbar.brush("Red", 40);
    toolbar.restore();
    expect(game.getToolbar()).toEqual({ tool: "brush", color: "rgb(0, 0, 0)", size: 10 });
    document.querySelector(SELECTORS.toolbar)?.remove();
    expect(() => toolbar.restore()).not.toThrow();
    expect(() => toolbar.brush("Green", 10)).toThrow("no colour control");
    expect(() => toolbar.fill("Green", () => {})).toThrow("no brush control");
  });

  it("hasSceneControls: whether every colour, size and tool of the steps is there", () => {
    start();
    const step = { layer: "subject", what: "x", priority: 0 } as const;
    const points = [{ x: 1, y: 1 }];
    const line: SceneStep = { ...step, points, tool: "brush", colour: "Red", size: 4 };
    const fill: SceneStep = { ...step, points, tool: "fill", colour: "Green" };
    expect(hasSceneControls([line, fill])).toBe(true);
    document.querySelector(`${SELECTORS.colors}[style*="rgb(0, 204, 0)"]`)?.remove();
    expect(hasSceneControls([line])).toBe(true);
    expect(hasSceneControls([line, fill])).toBe(false);
    document.querySelectorAll(SELECTORS.tools)[1]?.remove();
    expect(hasSceneControls([{ ...line, tool: "fill" }])).toBe(false);
    document.querySelectorAll(SELECTORS.sizes)[0]?.remove();
    expect(hasSceneControls([{ ...line, size: 40 }])).toBe(false); // the presets go by their place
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
