// Fake skribbl.io game for AutoSketch's integration tests (docs/specs/06-testing-release.md §2).
// Written by us from the behavior described in docs/specs/02-skribbl-integration.md, NOT from
// skribbl.io's code. It deliberately doesn't import src/skribbl/selectors.ts: the fake restates the
// spec on its own, so a mistake in selectors.ts shows up as a test failure instead of being
// copied into the fake.
//
// Behavior spec 02 marks "confirmed from code", which tests here rely on:
// - A brush pointerdown draws a dot at once (a segment from the point to itself).
// - The throttle counts from the last accepted move; a pointerdown doesn't reset it.
// - Only the drawer's input draws, but pointerup/pointercancel are always handled, so a pointer
//   still down when the turn ends stays active (and blocks the next turn) until it is released.
// - endTurn() hides the word but leaves its text in place, so "word has text" alone is not a turn.
// - Color swatches react only to pointerdown with button 0.
//
// Clearing (spec 02 §6a, seen live 2026-12-23): a click on the second action, by anyone's hand,
// wipes the drawer's canvas at once; a stroke under way goes on after it. Undo, the first action, takes
// off the last stroke or fill that is on it.
//
// The canvas's pixels are what the brush and the fill leave (spec 02 §5a), written here a second time
// from the spec: the code that this is a test for has its own (packages/shared/src/scene/game-canvas.ts).
//
// The chat box is a plain text field that nobody listens to.
//
// The choose phase, from docs/specs/07-word-choice.md §2 (seen live 2026-12-22):
// - The drawer's offered words are `div.word`s in `.overlay-content .words`, which has class "show";
//   every overlay state first removes "show" from all of .overlay-content's children.
// - Picking a word changes nothing in `.words`: it keeps "show" and its words into the turn.
// - Combination mode interleaves first and second candidates; the second ones have inline
//   `display: none` until a first word is picked, which hides the first ones the same way.
import html from "./fake-skribbl.html?raw";

/** The game drops a pointermove sooner than this after the last one it accepted (spec 02 §4). */
const MOVE_THROTTLE_MS = 1000 / 90;
/** The mouse: the one pointer id a browser always knows (Chrome uses 1). */
const MOUSE_POINTER_ID = 1;
const HIDDEN_CLASS = "toolbar-hidden";
const LOGGED_EVENTS = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "pointerover",
  "pointerout",
  "pointerenter",
  "pointerleave",
  "mousedown",
  "mousemove",
  "mouseup",
  "mouseover",
  "mouseout",
  "click",
  "dblclick",
  "contextmenu",
  "wheel",
  "keydown",
  "keyup",
] as const;

export type Point = { x: number; y: number };
export type Rect = { left: number; top: number; width: number; height: number };
export type Tool = "brush" | "fill";
export type ToolbarState = { tool: Tool; color: string; size: number };

/**
 * A brush command, in canvas pixels: from the previous point to this one for an accepted
 * pointermove, or from the point to itself (a dot) for a brush pointerdown.
 */
export type Segment = {
  /** 0 for the first stroke the game accepted, then 1, 2, … (each ends with an undo checkpoint). */
  stroke: number;
  from: Point;
  to: Point;
  color: string;
  size: number;
  time: number;
};
export type DroppedMove = {
  stroke: number;
  point: Point;
  time: number;
  sinceLastAcceptedMs: number;
};
export type Fill = { point: Point; color: string; time: number };
/** The canvas was cleared; `midStroke`: while the game was tracking a pointer. */
export type Clear = { time: number; midStroke: boolean };

/** A pointer, mouse, click, wheel or key event dispatched anywhere on the page. */
export type LoggedEvent = {
  type: string;
  /** "canvas", "tool:<i>", "color:<i>", "size:<i>", "action:<i>", else "<tag>#<id>" or "<tag>". */
  target: string;
  isTrusted: boolean;
  time: number;
  pointerId?: number;
  button?: number;
  clientX?: number;
  clientY?: number;
};

export type FakeGameOptions = {
  /** Start inside a room (#game displayed). Default true. */
  inRoom?: boolean;
  /** The canvas's pixel size (its width/height attributes). Default 800 × 600. */
  canvasSize?: { width: number; height: number };
  /** Where the canvas is on screen (its getBoundingClientRect). Default 600 × 450 at (140, 96), so scaled 0.75. */
  canvasRect?: Rect;
  /** Toolbar state at the start. Default brush, black, size 10. */
  toolbar?: Partial<ToolbarState>;
  /** Clock in ms for the throttle and the logs. Default performance.now(). */
  now?: () => number;
  /**
   * For a real browser (e2e/image-drop.ts): it has its own layout, canvas and pointer capture, so the
   * stand-ins for them, which happy-dom needs, are left out. The user's input is real there too, so
   * `canvasRect` and the `user…` helpers are for happy-dom only.
   */
  realBrowser?: boolean;
};

export type FakeGame = {
  canvas: HTMLCanvasElement;
  /**
   * Make it your turn to draw `word`, on a blank canvas; the clock counts down from `seconds` and ends
   * the turn at 0.
   */
  startMyTurn(word: string, seconds: number): void;
  /** End the turn (also between turns: the game re-adds toolbar-hidden on every state change). */
  endTurn(): void;
  joinRoom(): void;
  leaveRoom(): void;
  isMyTurn(): boolean;
  /** The pointer id the game is tracking, or null. */
  activePointer(): number | null;
  /** Every brush command so far, cleared ones too. */
  getSegments(): Segment[];
  /** The brush commands on the canvas: since the last clear, without the undone strokes. */
  getInk(): Segment[];
  /** The canvas as it is now, fills too: red, green, blue and alpha per pixel. */
  getPixels(): Uint8ClampedArray;
  getClears(): Clear[];
  getDroppedMoves(): DroppedMove[];
  getFills(): Fill[];
  getEvents(): LoggedEvent[];
  /** Exceptions thrown inside the game's handlers (a browser would report them as uncaught errors). */
  getErrors(): Error[];
  getToolbar(): ToolbarState;
  /** Move or resize the canvas on screen. */
  setCanvasRect(rect: Rect): void;
  /** A real (trusted) mouse press on canvas pixel (x, y), as when the user starts drawing. */
  userPointerDown(x: number, y: number): void;
  /** Release the real mouse at its last position. */
  userPointerUp(): void;
  /**
   * The drawer's choose phase (spec 07 §2): `words` are offered in the overlay, and `#game-wrapper`
   * keeps toolbar-hidden. With `combination` (the second words, one per first word) it is
   * Combination mode: each second word follows its first word in the DOM, hidden until a first word
   * is picked. Not during your turn.
   */
  offerWords(words: string[], options?: { combination?: string[] }): void;
  /** Another player is choosing: the overlay shows "<name> is choosing a word!" and no words. */
  othersChoosing(name: string): void;
  /** The user clicks the i-th offered word (the i-th first word in Combination mode); returns it. */
  pickWord(i: number): string;
  /** Combination mode, after pickWord: the user clicks the i-th second word; returns it. */
  pickSecond(i: number): string;
  /** The words the game got a click for, in order. */
  getPicks(): string[];
  /** Stop the clock, remove listeners, restore the patched pointer-capture methods, empty the page. */
  dispose(): void;
};

let current: FakeGame | null = null;

/** Loads fake-skribbl.html into the document and runs the fake game on it. One at a time. */
export function createFakeGame(options: FakeGameOptions = {}): FakeGame {
  if (current !== null) throw new Error("fake skribbl: dispose() the previous fake game first");
  const now = options.now ?? (() => performance.now());

  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.title = parsed.title;
  document.body.innerHTML = parsed.body.innerHTML;

  const gameRoot = find<HTMLElement>("#game");
  const wrapper = find<HTMLElement>("#game-wrapper");
  const description = find<HTMLElement>("#game-word .description");
  const wordText = find<HTMLElement>("#game-word .word");
  const clock = find<HTMLElement>("#game-clock .text");
  const canvas = find<HTMLCanvasElement>("#game-canvas canvas");
  const tools = Array.from(document.querySelectorAll<HTMLElement>(".toolbar-group-tools .tool"));
  const colors = Array.from(document.querySelectorAll<HTMLElement>(".colors .color"));
  const sizes = Array.from(document.querySelectorAll<HTMLElement>(".sizes .size"));
  const actions = Array.from(
    document.querySelectorAll<HTMLElement>(".toolbar-group-actions .tool"),
  );
  const overlay = find<HTMLElement>("#game-canvas .overlay-content");
  const overlayText = find<HTMLElement>("#game-canvas .overlay-content .text");
  const wordsBox = find<HTMLElement>("#game-canvas .overlay-content .words");
  const reveal = find<HTMLElement>("#game-canvas .overlay-content .reveal");
  const revealWord = find<HTMLElement>("#game-canvas .overlay-content .reveal .word");
  /** The offered words' elements, in DOM order; first and second words for Combination mode. */
  let firstWords: HTMLElement[] = [];
  let secondWords: HTMLElement[] = [];
  const picks: string[] = [];

  canvas.width = options.canvasSize?.width ?? 800;
  canvas.height = options.canvasSize?.height ?? 600;
  const realBrowser = options.realBrowser ?? false;
  let rect: Rect = options.canvasRect ?? { left: 140, top: 96, width: 600, height: 450 };
  if (!realBrowser) {
    // happy-dom has no layout, so the page's geometry comes from here.
    canvas.getBoundingClientRect = () => new DOMRect(rect.left, rect.top, rect.width, rect.height);
    // Nor does it draw: the pixels are kept here.
    Object.defineProperty(canvas, "getContext", {
      configurable: true,
      value: (kind: string) => (kind === "2d" ? { getImageData: readPixels } : null),
    });
  }

  const toolbar: ToolbarState = {
    tool: "brush",
    color: "rgb(0, 0, 0)",
    size: 10,
    ...options.toolbar,
  };
  const segments: Segment[] = [];
  /** What is on the canvas, in order. `press`: the press that it is from, for Undo. */
  let marks: ({ press: number } & ({ segment: Segment } | { fill: Fill }))[] = [];
  let press = -1;
  let pixels: Pixels = whitePixels(canvas);
  const clears: Clear[] = [];
  const dropped: DroppedMove[] = [];
  const fills: Fill[] = [];
  const events: LoggedEvent[] = [];
  const errors: Error[] = [];
  let myTurn = false;
  let clockTimer: ReturnType<typeof setInterval> | undefined;
  let userPoint: Point = { x: 0, y: 0 };
  // The game's pointer tracking (spec 02 §4).
  let activePointer: number | null = null;
  let lastPoint: Point | null = null;
  let stroke = -1;
  let lastAcceptedMove: number | null = null;

  // A real browser throws NotFoundError when the id isn't an active pointer, which is what makes
  // synthetic pointer ids fail without the main-world shim (spec 02 §4). Only the mouse is known.
  const realSetPointerCapture = Element.prototype.setPointerCapture;
  const realReleasePointerCapture = Element.prototype.releasePointerCapture;
  if (!realBrowser) {
    Element.prototype.setPointerCapture = (pointerId: number) => requireKnownPointer(pointerId);
    Element.prototype.releasePointerCapture = (pointerId: number) => requireKnownPointer(pointerId);
  }

  function toCanvas(e: MouseEvent): Point {
    const box = canvas.getBoundingClientRect();
    return {
      x: Math.floor(((e.clientX - box.left) / box.width) * canvas.width),
      y: Math.floor(((e.clientY - box.top) / box.height) * canvas.height),
    };
  }

  const onPointerDown = guarded((e: PointerEvent) => {
    if (activePointer !== null) return; // one pointer at a time
    if (!myTurn || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId); // throws for an unknown id, aborting the handler
    activePointer = e.pointerId;
    const point = toCanvas(e);
    press += 1;
    if (toolbar.tool === "fill") {
      const fill = { point, color: toolbar.color, time: now() };
      fills.push(fill);
      marks.push({ press, fill });
      show(pourInto(pixels, fill));
      return;
    }
    stroke += 1;
    lastPoint = point;
    // The dot doesn't count as an accepted move for the throttle.
    addSegment(point, point, now());
  });

  const onPointerMove = guarded((e: PointerEvent) => {
    if (e.pointerId !== activePointer || lastPoint === null || !myTurn) return;
    const time = now();
    const point = toCanvas(e);
    if (lastAcceptedMove !== null && time - lastAcceptedMove < MOVE_THROTTLE_MS) {
      dropped.push({ stroke, point, time, sinceLastAcceptedMs: time - lastAcceptedMove });
      return;
    }
    lastAcceptedMove = time;
    addSegment(lastPoint, point, time);
    lastPoint = point;
  });

  const onPointerEnd = guarded((e: PointerEvent) => {
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    lastPoint = null;
    canvas.releasePointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerEnd);
  canvas.addEventListener("pointercancel", onPointerEnd);
  tools.forEach((element, i) => {
    element.addEventListener("click", () => (toolbar.tool = i === 0 ? "brush" : "fill"));
  });
  colors.forEach((element) => {
    element.addEventListener("pointerdown", (e) => {
      if (e.button === 0) toolbar.color = getComputedStyle(element).backgroundColor;
    });
  });
  sizes.forEach((element) => {
    element.addEventListener("click", () => (toolbar.size = Number(element.dataset.size)));
  });
  find<HTMLElement>('[data-action="clear"]').addEventListener("click", () => {
    if (!myTurn) return;
    marks = [];
    clears.push({ time: now(), midStroke: activePointer !== null });
    repaint();
  });
  find<HTMLElement>('[data-action="undo"]').addEventListener("click", () => {
    const last = marks.at(-1)?.press;
    if (!myTurn || last === undefined) return;
    marks = marks.filter((mark) => mark.press !== last);
    repaint();
  });
  repaint();

  function addSegment(from: Point, to: Point, time: number): void {
    const segment = { stroke, from, to, color: toolbar.color, size: toolbar.size, time };
    segments.push(segment);
    marks.push({ press, segment });
    show(brushOn(pixels, segment));
  }

  /** The canvas white, then what is on it. A canvas that was resized starts anew too. */
  function repaint(): void {
    pixels = whitePixels(canvas);
    for (const mark of marks) {
      if ("segment" in mark) brushOn(pixels, mark.segment);
      else pourInto(pixels, mark.fill);
    }
    show({ left: 0, top: 0, width: canvas.width, height: canvas.height });
  }

  /** In a real browser: the changed part of the pixels, on its canvas. */
  function show({ left, top, width, height }: Rect): void {
    if (!realBrowser) return;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("fake skribbl: no 2D context");
    const image = new ImageData(pixels.data, pixels.width, pixels.height);
    context.putImageData(image, 0, 0, left, top, width, height);
  }

  function readPixels(x: number, y: number, width: number, height: number) {
    if (x !== 0 || y !== 0 || width !== canvas.width || height !== canvas.height) {
      throw new Error("fake skribbl: read the whole canvas");
    }
    if (pixels.width !== width || pixels.height !== height) repaint();
    return { data: pixels.data.slice(), width, height };
  }

  const logEvent = (e: Event) => {
    const entry: LoggedEvent = {
      type: e.type,
      target: describeTarget(e.target),
      isTrusted: e.isTrusted === true, // happy-dom reports null for synthetic events
      time: now(),
    };
    if (e instanceof MouseEvent) {
      entry.button = e.button;
      entry.clientX = e.clientX;
      entry.clientY = e.clientY;
    }
    if (e instanceof PointerEvent) entry.pointerId = e.pointerId;
    events.push(entry);
  };
  for (const type of LOGGED_EVENTS) window.addEventListener(type, logEvent, true);

  function describeTarget(target: EventTarget | null): string {
    if (target === canvas) return "canvas";
    if (!(target instanceof Element)) return target === document ? "document" : "window";
    for (const [name, list] of [
      ["tool", tools],
      ["color", colors],
      ["size", sizes],
      ["action", actions],
      ["word", Array.from(wordsBox.children)],
    ] as const) {
      const i = list.indexOf(target as HTMLElement);
      if (i >= 0) return `${name}:${i}`;
    }
    const tag = target.tagName.toLowerCase();
    return target.id ? `${tag}#${target.id}` : tag;
  }

  /** Runs a game handler like a browser would: an exception stops the handler and is reported. */
  function guarded<E extends Event>(handler: (e: E) => void): (e: E) => void {
    return (e) => {
      try {
        handler(e);
      } catch (error) {
        errors.push(error instanceof Error ? error : new Error(String(error)));
      }
    };
  }

  function dispatchTrusted(type: string, point: Point, buttons: number): void {
    const event = new PointerEvent(type, {
      pointerId: MOUSE_POINTER_ID,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons,
      clientX: rect.left + ((point.x + 0.5) / canvas.width) * rect.width,
      clientY: rect.top + ((point.y + 0.5) / canvas.height) * rect.height,
      pressure: buttons === 0 ? 0 : 0.5,
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    Object.defineProperty(event, "isTrusted", { value: true });
    canvas.dispatchEvent(event);
  }

  function joinRoom(): void {
    gameRoot.style.display = "flex";
  }

  /** A new overlay state: "show" comes off every child of .overlay-content first (spec 07 §2). */
  function showOverlay(...shown: HTMLElement[]): void {
    for (const child of Array.from(overlay.children)) child.classList.remove("show");
    for (const element of shown) element.classList.add("show");
  }

  function endTurn(): void {
    if (clockTimer !== undefined) clearInterval(clockTimer);
    clockTimer = undefined;
    if (myTurn) {
      revealWord.textContent = wordText.textContent;
      showOverlay(reveal);
    }
    myTurn = false;
    wrapper.classList.add(HIDDEN_CLASS);
    wordText.style.display = "none";
    description.textContent = "WAITING";
  }

  function offeredWord(word: string, hidden: boolean): HTMLElement {
    const element = document.createElement("div");
    element.className = "word";
    element.textContent = word;
    if (hidden) element.style.display = "none";
    element.addEventListener("click", () => {
      picks.push(word);
      // Combination mode's first pick swaps the candidates; nothing else changes in .words.
      if (secondWords.length > 0 && firstWords.includes(element)) {
        for (const first of firstWords) first.style.display = "none";
        for (const second of secondWords) second.style.display = "";
        overlayText.textContent = "Choose the second word";
      }
    });
    return element;
  }

  /** A user's click: trusted, like userPointerDown. */
  function userClick(element: HTMLElement | undefined, what: string): string {
    if (element === undefined || getComputedStyle(element).display === "none") {
      throw new Error(`fake skribbl: no ${what} is shown to pick`);
    }
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(event, "isTrusted", { value: true });
    element.dispatchEvent(event);
    return element.textContent ?? "";
  }

  const game: FakeGame = {
    canvas,
    startMyTurn(word, seconds) {
      if (myTurn) throw new Error("fake skribbl: already your turn; call endTurn() first");
      if (!Number.isInteger(seconds) || seconds < 1) {
        throw new Error(`fake skribbl: seconds must be a positive integer, got ${seconds}`);
      }
      joinRoom();
      let left = seconds;
      clock.textContent = String(left);
      description.textContent = "DRAW THIS";
      wordText.textContent = word;
      wordText.style.display = "";
      marks = [];
      repaint();
      myTurn = true;
      wrapper.classList.remove(HIDDEN_CLASS);
      clockTimer = setInterval(() => {
        left -= 1;
        clock.textContent = String(left);
        if (left <= 0) endTurn();
      }, 1000);
    },
    endTurn,
    joinRoom,
    offerWords(words, { combination } = {}) {
      if (myTurn) throw new Error("fake skribbl: words are offered between turns; endTurn() first");
      if (words.length === 0) throw new Error("fake skribbl: offer at least one word");
      if (combination !== undefined && combination.length !== words.length) {
        throw new Error("fake skribbl: Combination mode offers one second word per first word");
      }
      joinRoom();
      wrapper.classList.add(HIDDEN_CLASS);
      firstWords = words.map((word) => offeredWord(word, false));
      secondWords = (combination ?? []).map((word) => offeredWord(word, true));
      // First and second candidates interleaved, in DOM order.
      wordsBox.replaceChildren(
        ...firstWords.flatMap((first, i) => [first, ...secondWords.slice(i, i + 1)]),
      );
      overlayText.textContent = combination ? "Choose the first word" : "Choose a word";
      showOverlay(overlayText, wordsBox);
    },
    othersChoosing(name) {
      if (myTurn) throw new Error("fake skribbl: endTurn() first");
      joinRoom();
      wrapper.classList.add(HIDDEN_CLASS);
      firstWords = [];
      secondWords = [];
      wordsBox.replaceChildren();
      overlayText.textContent = `${name} is choosing a word!`;
      showOverlay(overlayText);
    },
    pickWord: (i) => userClick(firstWords[i], `word ${i}`),
    pickSecond(i) {
      if (secondWords.length === 0) throw new Error("fake skribbl: not Combination mode");
      return userClick(secondWords[i], `second word ${i}`);
    },
    getPicks: () => [...picks],
    leaveRoom() {
      endTurn();
      gameRoot.style.display = "none";
    },
    isMyTurn: () => myTurn,
    activePointer: () => activePointer,
    getSegments: () => structuredClone(segments),
    getInk: () =>
      structuredClone(marks.flatMap((mark) => ("segment" in mark ? [mark.segment] : []))),
    getPixels: () => readPixels(0, 0, canvas.width, canvas.height).data,
    getClears: () => structuredClone(clears),
    getDroppedMoves: () => structuredClone(dropped),
    getFills: () => structuredClone(fills),
    getEvents: () => structuredClone(events),
    getErrors: () => [...errors],
    getToolbar: () => ({ ...toolbar }),
    setCanvasRect(next) {
      rect = { ...next };
    },
    userPointerDown(x, y) {
      userPoint = { x, y };
      dispatchTrusted("pointerdown", userPoint, 1);
    },
    userPointerUp() {
      dispatchTrusted("pointerup", userPoint, 0);
    },
    dispose() {
      if (clockTimer !== undefined) clearInterval(clockTimer);
      clockTimer = undefined;
      for (const type of LOGGED_EVENTS) window.removeEventListener(type, logEvent, true);
      Element.prototype.setPointerCapture = realSetPointerCapture;
      Element.prototype.releasePointerCapture = realReleasePointerCapture;
      document.body.replaceChildren();
      document.title = "";
      current = null;
    },
  };
  current = game;
  if (options.inRoom ?? true) joinRoom();
  return game;
}

type Pixels = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> };

function whitePixels({ width, height }: { width: number; height: number }): Pixels {
  return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
}

const channels = (color: string) => (color.match(/\d+/g) ?? []).slice(0, 3).map(Number);

/**
 * Spec 02 §5a: at every pixel of the straight line (Bresenham's), a round spot of every pixel nearer
 * than half the size, rounded down. Returns the part of the canvas that it may have changed.
 */
function brushOn({ width, height, data }: Pixels, { from, to, color, size }: Segment): Rect {
  const rgb = channels(color);
  const radius = Math.floor(size / 2);
  const spot: Point[] = [];
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) if (Math.hypot(x, y) < radius) spot.push({ x, y });
  }
  const dx = Math.abs(to.x - from.x);
  const dy = -Math.abs(to.y - from.y);
  let error = dx + dy;
  const at = { ...from };
  for (;;) {
    for (const { x, y } of spot) {
      const [column, row] = [at.x + x, at.y + y];
      if (column < 0 || row < 0 || column >= width || row >= height) continue;
      data.set(rgb, (row * width + column) * 4);
    }
    if (at.x === to.x && at.y === to.y) break;
    const double = 2 * error;
    if (double > dy) {
      error += dy;
      at.x += Math.sign(to.x - from.x);
    }
    if (double < dx) {
      error += dx;
      at.y += Math.sign(to.y - from.y);
    }
  }
  const left = Math.max(0, Math.min(from.x, to.x) - radius);
  const top = Math.max(0, Math.min(from.y, to.y) - radius);
  const right = Math.min(width, Math.max(from.x, to.x) + radius + 1);
  const bottom = Math.min(height, Math.max(from.y, to.y) + radius + 1);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * Spec 02 §5a: from the pressed pixel up, down, left and right to those whose red, green and blue are
 * each at most 2 from the pressed pixel's, but for those that have the new color. Returns what to show.
 */
function pourInto({ width, height, data }: Pixels, { point, color }: Fill): Rect {
  const everything = { left: 0, top: 0, width, height };
  const rgb = channels(color);
  const start = (point.y * width + point.x) * 4;
  const old = data.slice(start, start + 3);
  const takes = (i: number) =>
    old.every((value, c) => Math.abs((data[i * 4 + c] ?? 0) - value) <= 2) &&
    rgb.some((value, c) => data[i * 4 + c] !== value);
  const waiting = [point.y * width + point.x];
  for (let i = waiting.pop(); i !== undefined; i = waiting.pop()) {
    if (!takes(i)) continue;
    data.set(rgb, i * 4);
    const column = i % width;
    if (column > 0) waiting.push(i - 1);
    if (column < width - 1) waiting.push(i + 1);
    if (i >= width) waiting.push(i - width);
    if (i < width * (height - 1)) waiting.push(i + width);
  }
  return everything;
}

function requireKnownPointer(pointerId: number): void {
  if (pointerId !== MOUSE_POINTER_ID) {
    throw new DOMException(
      `No active pointer with the given id (${pointerId}) is found.`,
      "NotFoundError",
    );
  }
}

function find<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) throw new Error(`fake-skribbl.html has no element for ${selector}`);
  return element;
}
