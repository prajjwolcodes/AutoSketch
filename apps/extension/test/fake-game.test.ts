// Tests for the fake skribbl.io page itself (docs/specs/06-testing-release.md §2), so the turn
// detector and drawing tests can rely on it. Also cross-checks src/skribbl/selectors.ts against the
// fake, which was written separately from spec 02.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTION_INDEX,
  BLACK,
  BRUSH_SIZES,
  SELECTORS,
  TOOLBAR_EVENTS,
  TOOLBAR_HIDDEN_CLASS,
  TOOL_INDEX,
  type SelectorName,
} from "../src/skribbl/selectors";
import { installPointerCaptureShim } from "../src/skribbl/pointer-shim";
import { createFakeGame, type FakeGame, type FakeGameOptions } from "./fixtures/fake-game";

const RED = "rgb(239, 19, 11)";

let game: FakeGame;
let t: number;

function setup(options: FakeGameOptions = {}): FakeGame {
  game = createFakeGame({ now: () => t, ...options });
  return game;
}

beforeEach(() => {
  t = 0;
});

afterEach(() => {
  game.dispose();
  vi.useRealTimers();
});

const $ = (name: SelectorName) => document.querySelector<HTMLElement>(SELECTORS[name]);
const $$ = (name: SelectorName) =>
  Array.from(document.querySelectorAll<HTMLElement>(SELECTORS[name]));
const displayed = (element: HTMLElement | null) =>
  element !== null && getComputedStyle(element).display !== "none";

/** Recorded segments as [fromX, fromY, toX, toY]; a dot has from = to. */
const lines = () => game.getSegments().map((s) => [s.from.x, s.from.y, s.to.x, s.to.y]);

/** Client coordinates for canvas pixel (x, y), by the inverse formula in spec 02 §3. */
function clientFor(x: number, y: number) {
  const rect = game.canvas.getBoundingClientRect();
  return {
    clientX: rect.left + ((x + 0.5) / game.canvas.width) * rect.width,
    clientY: rect.top + ((y + 0.5) / game.canvas.height) * rect.height,
  };
}

/** Dispatches a synthetic pointer event on the canvas, shaped like spec 02 §4's template. */
function pointer(type: string, x: number, y: number, pointerId = 1, init: PointerEventInit = {}) {
  game.canvas.dispatchEvent(
    new PointerEvent(type, {
      pointerId,
      pointerType: "mouse",
      isPrimary: true,
      button: type === "pointermove" ? -1 : 0,
      buttons: type === "pointerup" ? 0 : 1,
      pressure: type === "pointerup" ? 0 : 0.5,
      ...clientFor(x, y),
      bubbles: true,
      cancelable: true,
      composed: true,
      ...init,
    }),
  );
}

/** One stroke through `points`, `gapMs` apart on the fake clock. */
function stroke(points: [number, number][], { pointerId = 1, gapMs = 20 } = {}) {
  const [first, ...rest] = points;
  if (first === undefined) return;
  pointer("pointerdown", ...first, pointerId);
  for (const point of rest) {
    t += gapMs;
    pointer("pointermove", ...point, pointerId);
  }
  t += gapMs;
  pointer("pointerup", ...(rest.at(-1) ?? first), pointerId);
}

describe("markup vs selectors.ts", () => {
  it("every selector matches the expected elements", () => {
    setup();
    const counts: Record<SelectorName, number> = {
      wrapper: 1,
      wordContainer: 1,
      wordDescription: 1,
      wordText: 1,
      canvas: 1,
      clock: 1,
      gameBar: 1,
      toolbar: 1,
      tools: 2,
      colors: 26,
      sizes: BRUSH_SIZES.length,
      actions: 2,
      gameRoot: 1,
      wordChoices: 1,
      wordChoice: 0, // until words are offered
    };
    for (const name of Object.keys(SELECTORS) as SelectorName[]) {
      expect($$(name), name).toHaveLength(counts[name]);
    }
    expect($("canvas")).toBe(game.canvas);
    expect($("wordContainer")?.contains($("wordText"))).toBe(true);
    expect($("wordContainer")?.contains($("wordDescription"))).toBe(true);
  });

  it("TOOL_INDEX, BRUSH_SIZES, BLACK and TOOLBAR_EVENTS select what they name", () => {
    setup({ toolbar: { tool: "brush", color: RED, size: 40 } });
    $$("tools")[TOOL_INDEX.fill]?.dispatchEvent(
      new MouseEvent(TOOLBAR_EVENTS.tool, { bubbles: true }),
    );
    expect(game.getToolbar().tool).toBe("fill");
    $$("tools")[TOOL_INDEX.brush]?.dispatchEvent(
      new MouseEvent(TOOLBAR_EVENTS.tool, { bubbles: true }),
    );
    expect(game.getToolbar().tool).toBe("brush");

    BRUSH_SIZES.forEach((size, i) => {
      $$("sizes")[i]?.dispatchEvent(new MouseEvent(TOOLBAR_EVENTS.size, { bubbles: true }));
      expect(game.getToolbar().size).toBe(size);
    });

    const blacks = $$("colors").filter((c) => getComputedStyle(c).backgroundColor === BLACK);
    expect(blacks).toHaveLength(1);
    blacks[0]?.dispatchEvent(new PointerEvent(TOOLBAR_EVENTS.color, { button: 0, bubbles: true }));
    expect(game.getToolbar().color).toBe(BLACK);
  });
});

describe("clearing and pixels (spec 02 §6a)", () => {
  const act = (index: number) =>
    $$("actions")[index]?.dispatchEvent(new MouseEvent(TOOLBAR_EVENTS.action, { bubbles: true }));
  /** The canvas pixel at (x, y), as [r, g, b, a]. */
  function pixel(x: number, y: number): number[] {
    const { width, height } = game.canvas;
    const { data } = game.canvas.getContext("2d")!.getImageData(0, 0, width, height);
    return [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
  }

  it("the pixels follow the strokes, and Clear wipes them, only on your turn", () => {
    setup({ toolbar: { color: RED, size: 10 } });
    expect(pixel(100, 100)).toEqual([255, 255, 255, 255]);
    game.startMyTurn("cat", 80);
    stroke([
      [100, 100],
      [300, 100],
    ]);
    for (const x of [100, 200, 300]) expect(pixel(x, 100)).toEqual([239, 19, 11, 255]);
    expect(pixel(200, 110)).toEqual([255, 255, 255, 255]);

    act(ACTION_INDEX.clear);
    expect(game.getClears()).toEqual([{ time: t, midStroke: false }]);
    expect(game.getInk()).toEqual([]);
    expect(game.getSegments()).toHaveLength(2);
    expect(pixel(200, 100)).toEqual([255, 255, 255, 255]);

    game.endTurn();
    act(ACTION_INDEX.clear);
    expect(game.getClears()).toHaveLength(1);
  });

  it("a fill colors what its line encloses, and everything around if there is a gap (spec 02 §5a)", () => {
    setup({ toolbar: { size: 4 } });
    game.startMyTurn("cat", 80);
    const box: [number, number][] = [
      [100, 100],
      [200, 100],
      [200, 200],
      [100, 200],
      [100, 100],
    ];
    const fillAt = (x: number, y: number) => {
      const click = () => new MouseEvent(TOOLBAR_EVENTS.tool, { bubbles: true });
      $$("tools")[TOOL_INDEX.fill]?.dispatchEvent(click());
      stroke([[x, y]]);
      $$("tools")[TOOL_INDEX.brush]?.dispatchEvent(click());
    };
    const choose = (rgb: string) =>
      $$("colors")
        .find((c) => getComputedStyle(c).backgroundColor === rgb)
        ?.dispatchEvent(new PointerEvent(TOOLBAR_EVENTS.color, { button: 0, bubbles: true }));
    stroke(box);
    choose(RED);
    fillAt(150, 150);
    const [red, white, black] = [
      [239, 19, 11, 255],
      [255, 255, 255, 255],
      [0, 0, 0, 255],
    ];
    expect([pixel(150, 150), pixel(102, 102), pixel(50, 50)]).toEqual([red, red, white]);
    // A size 4 line is 3 pixels wide.
    expect([98, 99, 101, 102].map((x) => pixel(x, 150))).toEqual([white, black, black, red]);
    act(ACTION_INDEX.undo); // the fill is one step
    expect(pixel(150, 150)).toEqual(white);
    expect(pixel(100, 150)).toEqual(black);

    choose("rgb(255, 255, 255)");
    stroke([
      [100, 140],
      [100, 160],
    ]);
    choose(RED);
    fillAt(150, 150);
    expect([pixel(150, 150), pixel(50, 50), pixel(799, 599)]).toEqual([red, red, red]);
    expect(game.getFills()).toHaveLength(2);
    expect(pixel(100, 110)).toEqual(black);
  });

  it("Undo takes off the last stroke that is on the canvas, only on your turn", () => {
    setup();
    game.startMyTurn("cat", 80);
    for (const y of [100, 200, 300]) stroke([[100, y]]);
    const inkAt = () => game.getInk().map(({ from }) => from.y);
    act(ACTION_INDEX.undo);
    expect(inkAt()).toEqual([100, 200]);
    expect(pixel(100, 300)).toEqual([255, 255, 255, 255]);
    act(ACTION_INDEX.undo);
    expect(inkAt()).toEqual([100]);
    expect(game.getSegments()).toHaveLength(3);
    expect(game.getClears()).toEqual([]);
    game.endTurn();
    act(ACTION_INDEX.undo);
    expect(inkAt()).toEqual([100]);
    game.startMyTurn("dog", 80); // a turn starts on a blank canvas
    expect(inkAt()).toEqual([]);
  });

  it("a stroke under way goes on after a clear", () => {
    setup();
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 100, 100);
    t += 20;
    pointer("pointermove", 200, 100);
    act(ACTION_INDEX.clear);
    expect(game.getClears()).toEqual([{ time: t, midStroke: true }]);
    t += 20;
    pointer("pointermove", 200, 200);
    expect(game.getInk().map(({ from, to }) => [from, to])).toEqual([
      [
        { x: 200, y: 100 },
        { x: 200, y: 200 },
      ],
    ]);
  });
});

describe("turn state", () => {
  it("starts in a room, not drawing, word hidden", () => {
    setup();
    expect(displayed($("gameRoot"))).toBe(true);
    expect($("wrapper")?.classList.contains(TOOLBAR_HIDDEN_CLASS)).toBe(true);
    expect(displayed($("wordText"))).toBe(false);
    expect(game.isMyTurn()).toBe(false);
  });

  it("can start outside a room, and join or leave one", () => {
    setup({ inRoom: false });
    expect(displayed($("gameRoot"))).toBe(false);
    game.joinRoom();
    expect(getComputedStyle($("gameRoot")!).display).toBe("flex");
    game.leaveRoom();
    expect(displayed($("gameRoot"))).toBe(false);
  });

  it("startMyTurn shows the word, removes toolbar-hidden and sets the clock", () => {
    setup({ inRoom: false });
    game.startMyTurn("hot dog", 80);
    expect(displayed($("gameRoot"))).toBe(true);
    expect($("wrapper")?.classList.contains(TOOLBAR_HIDDEN_CLASS)).toBe(false);
    expect(displayed($("wordText"))).toBe(true);
    expect($("wordText")?.textContent).toBe("hot dog");
    expect($("wordDescription")?.textContent).toBe("DRAW THIS");
    expect($("clock")?.textContent).toBe("80");
    expect(game.isMyTurn()).toBe(true);
    expect(() => game.startMyTurn("cat", 80)).toThrow(/already your turn/);
  });

  it("endTurn re-adds toolbar-hidden and hides the word but leaves its text", () => {
    setup();
    game.startMyTurn("giraffe", 80);
    game.endTurn();
    expect($("wrapper")?.classList.contains(TOOLBAR_HIDDEN_CLASS)).toBe(true);
    expect(displayed($("wordText"))).toBe(false);
    expect($("wordText")?.textContent).toBe("giraffe");
    expect(game.isMyTurn()).toBe(false);
  });

  it("the clock counts down and ends the turn at 0", () => {
    vi.useFakeTimers();
    setup();
    game.startMyTurn("cat", 3);
    vi.advanceTimersByTime(1000);
    expect($("clock")?.textContent).toBe("2");
    vi.advanceTimersByTime(1999);
    expect(game.isMyTurn()).toBe(true);
    vi.advanceTimersByTime(1);
    expect($("clock")?.textContent).toBe("0");
    expect(game.isMyTurn()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("endTurn stops the clock", () => {
    vi.useFakeTimers();
    setup();
    game.startMyTurn("cat", 80);
    game.endTurn();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("choose phase (spec 07 §2)", () => {
  const texts = (elements: HTMLElement[]) => elements.map((e) => e.textContent);
  const shown = () => $$("wordChoice").filter(displayed);
  const overlayText = () => document.querySelector(".overlay-content .text")?.textContent;

  it("offers the drawer's words in .words, which is shown only while it has class show", () => {
    setup();
    expect(displayed($("wordChoices"))).toBe(false);
    game.offerWords(["Wales", "run", "puppet"]);
    expect($("wordChoices")?.classList.contains("show")).toBe(true);
    expect(displayed($("wordChoices"))).toBe(true);
    expect(texts($$("wordChoice"))).toEqual(["Wales", "run", "puppet"]);
    expect(shown()).toHaveLength(3);
    expect($("wrapper")?.classList.contains(TOOLBAR_HIDDEN_CLASS)).toBe(true);
    expect(game.isMyTurn()).toBe(false);
  });

  it("after the pick and into the turn, .words keeps show and its words; nothing in it changes", async () => {
    setup();
    game.offerWords(["Wales", "run", "puppet"]);
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((records) => mutations.push(...records));
    observer.observe($("wordChoices")!, { subtree: true, childList: true, attributes: true });
    expect(game.pickWord(1)).toBe("run");
    expect(game.getPicks()).toEqual(["run"]);
    game.startMyTurn("run", 80);
    await Promise.resolve(); // MutationObserver callbacks run as microtasks
    observer.disconnect();
    expect(mutations).toEqual([]);
    expect(displayed($("wordChoices"))).toBe(true);
    expect(texts($$("wordChoice"))).toEqual(["Wales", "run", "puppet"]);
    expect($("wrapper")?.classList.contains(TOOLBAR_HIDDEN_CLASS)).toBe(false);
  });

  it("the next overlay state takes show away: the reveal at the turn's end", () => {
    setup();
    game.offerWords(["cat"]);
    game.pickWord(0);
    game.startMyTurn("cat", 80);
    game.endTurn();
    expect(displayed($("wordChoices"))).toBe(false);
    expect(document.querySelector(".overlay-content .reveal span.word")?.textContent).toBe("cat");
    // The reveal's word is a .word in #game-canvas too: only selectors with .words leave it out.
    expect(document.querySelectorAll("#game-canvas .word")).toHaveLength(2);
    expect($$("wordChoice")).toHaveLength(1);
  });

  it("guessers see who is choosing, and no words", () => {
    setup();
    game.offerWords(["cat", "dog"]);
    game.othersChoosing("Bob");
    expect(displayed($("wordChoices"))).toBe(false);
    expect($$("wordChoice")).toEqual([]);
    expect(overlayText()).toBe("Bob is choosing a word!");
  });

  it("Combination mode interleaves the candidates and hides the second ones until a first pick", () => {
    setup();
    game.offerWords(["eye", "cloud"], { combination: ["baseball bat", "London Eye"] });
    expect(texts($$("wordChoice"))).toEqual(["eye", "baseball bat", "cloud", "London Eye"]);
    expect(texts(shown())).toEqual(["eye", "cloud"]);
    expect($$("wordChoice")[1]?.style.display).toBe("none");
    expect(overlayText()).toBe("Choose the first word");

    expect(game.pickWord(0)).toBe("eye");
    expect(texts(shown())).toEqual(["baseball bat", "London Eye"]);
    expect(overlayText()).toBe("Choose the second word");
    expect(game.pickSecond(0)).toBe("baseball bat");
    expect(game.getPicks()).toEqual(["eye", "baseball bat"]);
    game.startMyTurn("eye+baseball bat", 80);
    expect($("wordText")?.textContent).toBe("eye+baseball bat");
    expect(displayed($("wordChoices"))).toBe(true);
  });

  it("logs the user's pick as a trusted click on word:<i>, and refuses hidden words", () => {
    setup();
    game.offerWords(["eye"], { combination: ["bat"] });
    expect(() => game.pickSecond(0)).toThrow(/no second word 0 is shown/);
    game.pickWord(0);
    expect(game.getEvents()).toMatchObject([{ type: "click", target: "word:0", isTrusted: true }]);
    expect(() => game.pickWord(0)).toThrow(/no word 0 is shown/);
  });

  it("refuses to offer words during your turn", () => {
    setup();
    game.startMyTurn("cat", 80);
    expect(() => game.offerWords(["dog"])).toThrow(/between turns/);
  });
});

describe("pointer capture", () => {
  it("throws NotFoundError for unknown pointer ids, like a browser", () => {
    setup();
    const capture = (id: number) => () => game.canvas.setPointerCapture(id);
    const release = (id: number) => () => game.canvas.releasePointerCapture(id);
    expect(capture(9001)).toThrow(expect.objectContaining({ name: "NotFoundError" }));
    expect(release(9001)).toThrow(expect.objectContaining({ name: "NotFoundError" }));
    expect(capture(1)).not.toThrow();
    expect(release(1)).not.toThrow();
  });

  it("so a synthetic stroke draws nothing and the error is reported, not thrown to the sender", () => {
    setup();
    game.startMyTurn("cat", 80);
    expect(() =>
      stroke(
        [
          [10, 10],
          [20, 20],
          [30, 30],
        ],
        { pointerId: 9001 },
      ),
    ).not.toThrow();
    expect(game.getSegments()).toEqual([]);
    expect(game.activePointer()).toBeNull();
    expect(game.getErrors().map((e) => e.name)).toEqual(["NotFoundError"]);
  });

  it("with a shim that tolerates ids ≥ 9000, the same stroke draws", () => {
    setup();
    installPointerCaptureShim(); // the fake's dispose() restores the methods
    game.startMyTurn("cat", 80);
    stroke(
      [
        [10, 10],
        [20, 20],
        [30, 30],
      ],
      { pointerId: 9001 },
    );
    expect(lines()).toEqual([
      [10, 10, 10, 10],
      [10, 10, 20, 20],
      [20, 20, 30, 30],
    ]);
    expect(game.getErrors()).toEqual([]);
    expect(game.activePointer()).toBeNull();
  });

  it("dispose restores the original methods", () => {
    const original = Element.prototype.setPointerCapture;
    setup();
    expect(Element.prototype.setPointerCapture).not.toBe(original);
    game.dispose();
    expect(Element.prototype.setPointerCapture).toBe(original);
    setup(); // afterEach disposes this one
  });
});

describe("coordinate mapping (spec 02 §3)", () => {
  const pixels: [number, number][] = [
    [0, 0],
    [799, 0],
    [0, 599],
    [799, 599],
    [400, 300],
    [123, 457],
    [1, 1],
  ];

  it("maps client coordinates to canvas pixels through a scaled, offset rect", () => {
    setup(); // 800 × 600 canvas shown at 600 × 450
    game.startMyTurn("cat", 80);
    stroke(pixels);
    // The pointerdown's dot, then one segment per move.
    expect(game.getSegments().map((s) => s.to)).toEqual(pixels.map(([x, y]) => ({ x, y })));
  });

  it("uses the canvas's own pixel size and follows a moved or resized rect", () => {
    setup({
      canvasSize: { width: 1000, height: 500 },
      canvasRect: { left: 0, top: 0, width: 333, height: 777 },
    });
    game.startMyTurn("cat", 80);
    stroke([
      [0, 0],
      [999, 499],
    ]);
    game.setCanvasRect({ left: 50.5, top: 220, width: 1200, height: 600 });
    stroke([
      [0, 0],
      [999, 499],
    ]);
    expect(lines()).toEqual([
      [0, 0, 0, 0],
      [0, 0, 999, 499],
      [0, 0, 0, 0],
      [0, 0, 999, 499],
    ]);
  });

  it("records points outside the canvas as they are (no clamping)", () => {
    setup();
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 10, 10);
    t += 20;
    const rect = game.canvas.getBoundingClientRect();
    game.canvas.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 1,
        clientX: rect.left - 1,
        clientY: rect.bottom + 1,
      }),
    );
    expect(game.getSegments()[1]?.to).toEqual({ x: -2, y: 601 });
  });
});

describe("move throttle (spec 02 §4)", () => {
  it("drops moves < 1000/90 ms after the last accepted one, and draws from the last accepted point", () => {
    setup();
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 0, 0);
    const moves: [number, number][] = [
      [20, 10], // first move: accepted
      [25, 20], // 5 ms: dropped
      [31, 30], // 11 ms: dropped
      [31.2, 40], // 11.2 ms: accepted
      [37, 50], // 5.8 ms: dropped
      [44.4, 60], // 13.2 ms: accepted
    ];
    for (const [time, x] of moves) {
      t = time;
      pointer("pointermove", x, x);
    }
    expect(game.getSegments().map((s) => [s.from.x, s.to.x, s.time])).toEqual([
      [0, 0, 0], // the pointerdown's dot
      [0, 10, 20],
      [10, 40, 31.2],
      [40, 60, 44.4],
    ]);
    const dropped = game.getDroppedMoves();
    expect(dropped.map((d) => d.point.x)).toEqual([20, 30, 50]);
    expect(dropped.map((d) => d.sinceLastAcceptedMs)).toEqual([5, 11, expect.closeTo(5.8, 6)]);
  });

  it("a pointerdown and its dot don't reset the throttle", () => {
    setup();
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 0, 0);
    t = 100;
    pointer("pointermove", 10, 10); // accepted at 100
    t = 101;
    pointer("pointerup", 10, 10);
    t = 103;
    pointer("pointerdown", 50, 50); // dot at 103
    t = 105;
    pointer("pointermove", 60, 60); // 5 ms after the move at 100: dropped
    t = 111.2;
    pointer("pointermove", 70, 70); // 11.2 ms after it: accepted
    expect(game.getDroppedMoves()).toEqual([
      { stroke: 1, point: { x: 60, y: 60 }, time: 105, sinceLastAcceptedMs: 5 },
    ]);
    expect(lines()).toEqual([
      [0, 0, 0, 0],
      [0, 0, 10, 10],
      [50, 50, 50, 50],
      [50, 50, 70, 70],
    ]);
  });

  it("drops nothing at 13 ms spacing", () => {
    setup();
    game.startMyTurn("cat", 80);
    stroke(
      Array.from({ length: 50 }, (_, i): [number, number] => [i * 10, 300]),
      { gapMs: 13 },
    );
    expect(game.getDroppedMoves()).toEqual([]);
    expect(game.getSegments()).toHaveLength(50); // dot + 49 moves
  });
});

describe("the game's pointer rules", () => {
  // These use the shim (T4.3) and ids 9001/9002, so a second pointer could be captured: only the
  // game's one-pointer rule can stop it.
  it("tracks one pointer: a second pointerdown and other pointers' moves are ignored", () => {
    setup();
    installPointerCaptureShim(); // the fake's dispose() restores the methods
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 0, 0, 9001);
    pointer("pointerdown", 50, 50, 9002);
    t += 20;
    pointer("pointermove", 60, 60, 9002);
    t += 20;
    pointer("pointermove", 10, 10, 9001);
    expect(game.activePointer()).toBe(9001);
    expect(lines()).toEqual([
      [0, 0, 0, 0],
      [0, 0, 10, 10],
    ]);
    expect(game.getErrors()).toEqual([]);
  });

  it("a brush pointerdown draws a dot at once (a segment from the point to itself)", () => {
    setup({ toolbar: { color: RED, size: 20 } });
    game.startMyTurn("cat", 80);
    t = 5;
    pointer("pointerdown", 33, 44);
    expect(game.getSegments()).toEqual([
      { stroke: 0, from: { x: 33, y: 44 }, to: { x: 33, y: 44 }, color: RED, size: 20, time: 5 },
    ]);
  });

  it("numbers strokes, one per pointerdown … pointerup", () => {
    setup();
    game.startMyTurn("cat", 80);
    stroke([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
    stroke([
      [5, 5],
      [6, 6],
    ]);
    expect(game.getSegments().map((s) => s.stroke)).toEqual([0, 0, 0, 1, 1]);
  });

  it("only the drawer's pointerdown starts a stroke, and only with button 0", () => {
    setup();
    pointer("pointerdown", 0, 0); // between turns
    expect(game.activePointer()).toBeNull();
    stroke([
      [0, 0],
      [10, 10],
    ]);
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 0, 0, 1, { button: 2 });
    expect(game.activePointer()).toBeNull();
    stroke([
      [0, 0],
      [10, 10],
    ]);
    expect(game.getSegments()).toHaveLength(2); // dot + move
  });

  it("a pointer still down when the turn ends blocks the next turn until pointerup", () => {
    setup();
    installPointerCaptureShim(); // the fake's dispose() restores the methods
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 0, 0, 9001);
    t += 20;
    pointer("pointermove", 10, 10, 9001);
    game.endTurn();
    t += 20;
    pointer("pointermove", 20, 20, 9001); // not drawing any more
    expect(game.getSegments()).toHaveLength(2); // dot + move

    game.startMyTurn("dog", 80);
    stroke(
      [
        [100, 100],
        [110, 110],
      ],
      { pointerId: 9002 },
    ); // ignored: 9001 is still active
    expect(game.getSegments()).toHaveLength(2);
    pointer("pointerup", 20, 20, 9001);
    expect(game.activePointer()).toBeNull();
    stroke(
      [
        [100, 100],
        [110, 110],
      ],
      { pointerId: 9002 },
    );
    expect(game.getSegments()).toHaveLength(4);
    expect(game.getErrors()).toEqual([]);
  });

  it("pointercancel releases the pointer too", () => {
    setup();
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 0, 0);
    pointer("pointercancel", 0, 0);
    expect(game.activePointer()).toBeNull();
  });
});

describe("toolbar", () => {
  it("segments carry the color and size in use; colors react only to pointerdown with button 0", () => {
    setup({ toolbar: { tool: "brush", color: BLACK, size: 10 } });
    const red = $$("colors").find((c) => getComputedStyle(c).backgroundColor === RED);
    red?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    red?.dispatchEvent(new PointerEvent("pointerdown", { button: 2, bubbles: true }));
    expect(game.getToolbar().color).toBe(BLACK);
    red?.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));
    $$("sizes")[4]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    game.startMyTurn("cat", 80);
    stroke([
      [0, 0],
      [10, 10],
    ]);
    expect(game.getSegments()[0]).toMatchObject({ color: RED, size: 40 });
  });

  it("with the fill tool a pointerdown fills and moves draw nothing", () => {
    setup({ toolbar: { tool: "fill" } });
    game.startMyTurn("cat", 80);
    stroke([
      [5, 6],
      [10, 10],
    ]);
    expect(game.getFills()).toEqual([{ point: { x: 5, y: 6 }, color: BLACK, time: 0 }]);
    expect(game.getSegments()).toEqual([]);
    expect(game.activePointer()).toBeNull();
  });
});

describe("event log", () => {
  it("is empty until something is dispatched", () => {
    vi.useFakeTimers();
    setup();
    game.startMyTurn("cat", 5);
    vi.advanceTimersByTime(6000);
    expect(game.getEvents()).toEqual([]);
  });

  it("logs pointer events and clicks anywhere, with a named target", () => {
    setup();
    game.startMyTurn("cat", 80);
    $$("tools")[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    $$("colors")[1]?.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));
    $$("sizes")[2]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    t = 7;
    pointer("pointerdown", 0, 0, 9001);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(game.getEvents().map((e) => [e.type, e.target])).toEqual([
      ["click", "tool:0"],
      ["pointerdown", "color:1"],
      ["click", "size:2"],
      ["pointerdown", "canvas"],
      ["keydown", "body"],
    ]);
    expect(game.getEvents()[3]).toMatchObject({
      pointerId: 9001,
      button: 0,
      isTrusted: false,
      time: 7,
    });
  });

  it("logs events that don't bubble", () => {
    setup();
    game.canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: false }));
    $$("tools")[1]?.dispatchEvent(new MouseEvent("click", { bubbles: false }));
    expect(game.getEvents().map((e) => [e.type, e.target])).toEqual([
      ["pointerdown", "canvas"],
      ["click", "tool:1"],
    ]);
  });
});

describe("trusted user input (spec 06 §2 test 5)", () => {
  it("userPointerDown dispatches a trusted pointerdown on the canvas at the given pixel", () => {
    setup();
    const seen: boolean[] = [];
    game.canvas.addEventListener("pointerdown", (e) => seen.push(e.isTrusted), { capture: true });
    game.startMyTurn("cat", 80);
    pointer("pointerdown", 0, 0, 9001); // synthetic
    game.userPointerDown(30, 40);
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(true); // synthetic (happy-dom reports null, a browser false)
    expect(seen[1]).toBe(true);
    expect(game.getEvents().at(-1)).toMatchObject({
      type: "pointerdown",
      target: "canvas",
      isTrusted: true,
      pointerId: 1,
    });
    t += 20;
    pointer("pointermove", 35, 45, 1);
    game.userPointerUp();
    expect(lines()).toEqual([
      [30, 40, 30, 40],
      [30, 40, 35, 45],
    ]);
    expect(game.activePointer()).toBeNull();
  });
});

describe("dispose", () => {
  it("empties the page, stops logging and allows a new fake", () => {
    setup();
    const canvas = game.canvas;
    game.dispose();
    expect(document.body.children).toHaveLength(0);
    canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    setup();
    expect(game.getEvents()).toEqual([]);
  });

  it("refuses a second fake while one is running", () => {
    setup();
    expect(() => createFakeGame()).toThrow(/dispose\(\) the previous/);
  });
});
