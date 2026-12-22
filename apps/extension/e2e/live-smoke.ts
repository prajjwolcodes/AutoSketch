// Live smoke test (T3.1 in docs/TASKS.md). Starts a game in a private room on the real skribbl.io
// with two players and draws a circle the way the extension will (spec 02 §3–§4), to check spec 02
// against the live game.
//
// Not part of `pnpm test`: it needs the network, opens two visible browser windows and takes about
// 30 s. Run it with `pnpm --filter extension e2e:live`. Output goes to e2e/out/ (gitignored):
// canvas-A.png, canvas-B.png, page-A.png, page-B.png and results.json. Exit code 1 if the circle
// isn't on both canvases. E2E_CHANNEL=msedge runs it in Edge instead of Chrome.
//
// It runs on Node's built-in type stripping, which keeps each function's source as written.
// Playwright sends the page functions at the bottom to the browser as text, so each must be
// self-contained: no imports, no calls to other functions in this file.

import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import {
  BLACK,
  BRUSH_SIZES,
  LOBBY_SELECTORS,
  SELECTORS,
  TOOLBAR_HIDDEN_CLASS,
} from "../src/skribbl/selectors.ts";

const SITE = "https://skribbl.io/";
const OUT_DIR = fileURLToPath(new URL("./out/", import.meta.url));
const CHANNEL = process.env.E2E_CHANNEL ?? "chrome";
/** First id of our reserved synthetic pointer range (spec 02 §4). */
const RESERVED_POINTER_IDS_FROM = 9000;
const POINTER_ID = 9001;
/** Below the reserved range, so the shim leaves it alone: the control step. */
const CONTROL_POINTER_ID = 4242;
/** `MIN_MOVE_GAP_MS` in @autosketch/shared. Plain Node can't load that package (extensionless imports). */
const MOVE_GAP_MS = 13;
const CIRCLE_POINTS = 60;
const WAIT_AFTER_DRAWING_MS = 5_000;
/** As in spec 01's blank-canvas check. */
const BLANK_SAMPLES = 2_000;

type PlayerName = "A" | "B";
type Player = { name: PlayerName; page: Page };
type Phase = "setup" | "drawing" | "control";
type ConsoleError = {
  player: PlayerName;
  phase: Phase;
  kind: "console" | "pageerror";
  text: string;
  source: string;
};
type Point = { x: number; y: number };
/** What results.json holds. */
type Results = {
  date: string;
  browser: string;
  inviteUrl: string;
  drawer: PlayerName;
  wordsOffered: string[];
  /** Read when the drawer's turn started (spec 02 §2 conditions all true for the drawer). */
  states: Record<PlayerName, PageState>;
  drawerCanvasBeforeDrawing: { samples: number; nonWhite: number; blankWhite: boolean };
  circle: {
    points: number;
    pointerId: number;
    moves: number;
    minGapMs: number;
    durationMs: number;
  };
  inkAfter5s: Record<PlayerName, Ink>;
  control: { pointerId: number; point: Point; drewDot: boolean; pageErrors: string[] };
  consoleErrors: ConsoleError[];
};

let phase: Phase = "setup";
const startedAt = Date.now();
const step = (text: string) =>
  console.log(`[${((Date.now() - startedAt) / 1000).toFixed(1).padStart(5)} s] ${text}`);

async function main(): Promise<number> {
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ channel: CHANNEL, headless: false });
  const errors: ConsoleError[] = [];
  try {
    const a = await openPlayer(browser, "A", errors);
    const b = await openPlayer(browser, "B", errors);

    step("A creates a private room");
    await a.page.goto(SITE);
    await a.page.fill(LOBBY_SELECTORS.nameInput, "AutoSketch A");
    await a.page.click(LOBBY_SELECTORS.createRoom);
    await a.page.locator(SELECTORS.gameRoot).waitFor({ state: "visible", timeout: 60_000 });
    await a.page.waitForFunction(
      (selector) =>
        document.querySelector<HTMLInputElement>(selector)?.value.startsWith("https://"),
      LOBBY_SELECTORS.inviteLink,
    );
    const inviteUrl = await a.page.inputValue(LOBBY_SELECTORS.inviteLink);

    step(`B joins with the invite link ${inviteUrl}`);
    await b.page.goto(inviteUrl);
    await b.page.fill(LOBBY_SELECTORS.nameInput, "AutoSketch B");
    await b.page.click(LOBBY_SELECTORS.play);
    await b.page.locator(SELECTORS.gameRoot).waitFor({ state: "visible", timeout: 60_000 });
    await a.page.waitForTimeout(1_000); // let A's lobby list B

    step("A starts the game");
    await a.page.click(LOBBY_SELECTORS.startGame);
    const drawer = await waitForWordChoice([a, b], 30_000);
    const guesser = drawer === a ? b : a;
    const choices = drawer.page.locator(LOBBY_SELECTORS.wordChoice);
    const offered = (await choices.allTextContents()).map((word) => word.trim());
    step(`${drawer.name} is offered ${offered.join(" / ")} and picks the first`);
    await choices.first().click();
    const drawerState = await waitForTurn(drawer, 10_000);
    const guesserState = await readState(guesser);
    const canvas = drawerState.canvas;
    if (canvas === null) throw new Error("the drawer has no canvas");
    const before = await drawer.page.evaluate(sampleCanvas, {
      canvas: SELECTORS.canvas,
      samples: BLANK_SAMPLES,
    });
    step(
      `${drawer.name}'s turn: word "${drawerState.wordText}", clock ${drawerState.clock}, canvas ` +
        `${canvas.width}×${canvas.height} (shown at ${canvas.cssWidth}×${canvas.cssHeight}), ` +
        `blank white: ${before.nonWhite === 0} (${before.nonWhite} of ${before.samples} samples not white)`,
    );

    phase = "drawing";
    step(`install the pointer-capture shim, draw a ${CIRCLE_POINTS}-point circle`);
    await drawer.page.evaluate(installPointerCaptureShim, RESERVED_POINTER_IDS_FROM);
    const circle = circlePoints(canvas.width, canvas.height, CIRCLE_POINTS);
    const drawn = await drawer.page.evaluate(drawStroke, {
      canvas: SELECTORS.canvas,
      pointerId: POINTER_ID,
      path: [...circle, circle[0] as Point], // back to the start to close it
      gapMs: MOVE_GAP_MS,
    });
    step(
      `drawn: ${drawn.moves} moves in ${Math.round(drawn.durationMs)} ms, min gap ${drawn.minGapMs.toFixed(1)} ms`,
    );
    await drawer.page.waitForTimeout(WAIT_AFTER_DRAWING_MS);

    step("screenshots and pixel checks");
    for (const player of [a, b]) {
      await player.page
        .locator(SELECTORS.canvas)
        .screenshot({ path: `${OUT_DIR}canvas-${player.name}.png` });
      await player.page.screenshot({ path: `${OUT_DIR}page-${player.name}.png` });
    }
    const ink = {
      A: await a.page.evaluate(findInk, { canvas: SELECTORS.canvas, points: circle, reach: 2 }),
      B: await b.page.evaluate(findInk, { canvas: SELECTORS.canvas, points: circle, reach: 2 }),
    };

    phase = "control";
    const tap = { x: Math.round(canvas.width * 0.15), y: Math.round(canvas.height * 0.15) };
    step(
      `control: one tap with pointer id ${CONTROL_POINTER_ID} (not shimmed) at (${tap.x}, ${tap.y})`,
    );
    await drawer.page.evaluate(drawStroke, {
      canvas: SELECTORS.canvas,
      pointerId: CONTROL_POINTER_ID,
      path: [tap],
      gapMs: MOVE_GAP_MS,
    });
    await drawer.page.waitForTimeout(500);
    const controlInk = await drawer.page.evaluate(findInk, {
      canvas: SELECTORS.canvas,
      points: [tap],
      reach: 2,
    });

    const states =
      drawer === a ? { A: drawerState, B: guesserState } : { A: guesserState, B: drawerState };
    const results: Results = {
      date: new Date().toISOString(),
      browser: `${CHANNEL} ${browser.version()}`,
      inviteUrl,
      drawer: drawer.name,
      wordsOffered: offered,
      states,
      drawerCanvasBeforeDrawing: { ...before, blankWhite: before.nonWhite === 0 },
      circle: { points: CIRCLE_POINTS, pointerId: POINTER_ID, ...drawn },
      inkAfter5s: ink,
      control: {
        pointerId: CONTROL_POINTER_ID,
        point: tap,
        drewDot: controlInk.inked > 0,
        pageErrors: errors
          .filter((e) => e.phase === "control" && e.kind === "pageerror")
          .map((e) => e.text),
      },
      consoleErrors: errors,
    };
    await writeFile(`${OUT_DIR}results.json`, `${JSON.stringify(results, null, 2)}\n`);
    printSummary(results);
    return ink.A.inked === ink.A.total && ink.B.inked === ink.B.total ? 0 : 1;
  } finally {
    await browser.close();
  }
}

async function openPlayer(
  browser: Browser,
  name: PlayerName,
  errors: ConsoleError[],
): Promise<Player> {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    errors.push({
      player: name,
      phase,
      kind: "console",
      text: message.text(),
      source: message.location().url,
    });
  });
  page.on("pageerror", (error) => {
    errors.push({
      player: name,
      phase,
      kind: "pageerror",
      text: `${error.name}: ${error.message}`,
      source: page.url(),
    });
  });
  return { name, page };
}

/** The game picks the first drawer, so watch both players for the word choice. */
async function waitForWordChoice(players: Player[], timeoutMs: number): Promise<Player> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline;) {
    for (const player of players) {
      if (await player.page.locator(LOBBY_SELECTORS.wordChoice).first().isVisible()) return player;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no player was offered words within ${timeoutMs / 1000} s of starting`);
}

/** Polls until spec 02 §2's three conditions hold for this player. */
async function waitForTurn(player: Player, timeoutMs: number): Promise<PageState> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline;) {
    const state = await readState(player);
    if (isMyTurn(state)) return state;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${player.name} picked a word but spec 02 §2 never saw the turn start`);
}

function isMyTurn(state: PageState): boolean {
  return (
    state.gameRootDisplayed &&
    !state.wrapperToolbarHidden &&
    state.wordTextDisplayed &&
    state.wordText !== ""
  );
}

function readState(player: Player): Promise<PageState> {
  return player.page.evaluate(readPageState, {
    selectors: SELECTORS,
    hiddenClass: TOOLBAR_HIDDEN_CLASS,
    black: BLACK,
  });
}

function circlePoints(width: number, height: number, count: number): Point[] {
  const radius = Math.round(Math.min(width, height) * 0.3);
  return Array.from({ length: count }, (_, i) => ({
    x: Math.round(width / 2 + radius * Math.cos((2 * Math.PI * i) / count)),
    y: Math.round(height / 2 + radius * Math.sin((2 * Math.PI * i) / count)),
  }));
}

function printSummary(results: Results): void {
  console.log("\n=== Spec 02 checks");
  for (const name of ["A", "B"] as const) {
    const state = results.states[name];
    const missing = Object.entries(state.matches)
      .filter(([, count]) => count === 0)
      .map(([selector]) => selector);
    const role = name === results.drawer ? "drawer" : "guesser";
    console.log(
      `${name} (${role}): §1 selectors missing: ${missing.join(", ") || "none"}; sizes ${state.matches.sizes} ` +
        `(expected ${BRUSH_SIZES.length}); tools ${state.matches.tools}; black swatch ${state.blackSwatch}; ` +
        `§2 my turn ${isMyTurn(state)} (toolbar-hidden ${state.wrapperToolbarHidden}, word shown ` +
        `${state.wordTextDisplayed}, description "${state.wordDescription}")`,
    );
    const ink = results.inkAfter5s[name];
    console.log(
      `   circle after 5 s: ink at ${ink.inked}/${ink.total} points, color ${ink.inkColor}, center white ${ink.centerWhite}`,
    );
  }
  console.log(
    `control (pointer id < 9000, no shim): drew a dot ${results.control.drewDot}; page errors: ` +
      `${results.control.pageErrors.join(" | ") || "none"}`,
  );
  const ours = results.consoleErrors.filter((e) => e.phase !== "control");
  const fromGame = ours.filter((e) => /^https:\/\/([^/]+\.)?skribbl\.io\//.test(e.source));
  console.log(
    `console errors outside the control step: ${ours.length} (${fromGame.length} from skribbl.io itself)`,
  );
  for (const e of fromGame)
    console.log(`   ${e.player} ${e.phase} ${e.kind}: ${e.text} (${e.source})`);
  console.log(`\nfiles in ${OUT_DIR}`);
}

// ---- Page functions: run in the browser, so self-contained (see the note at the top). ----

type PageState = {
  /** Spec 02 §1 selector name → number of matching elements. */
  matches: Record<string, number>;
  gameRootDisplayed: boolean;
  wrapperToolbarHidden: boolean;
  wordDescription: string | null;
  wordText: string;
  wordTextDisplayed: boolean;
  clock: string | null;
  canvas: { width: number; height: number; cssWidth: number; cssHeight: number } | null;
  blackSwatch: boolean;
};

function readPageState(args: {
  selectors: typeof SELECTORS;
  hiddenClass: string;
  black: string;
}): PageState {
  const { selectors } = args;
  const displayed = (element: Element | null) =>
    element !== null && getComputedStyle(element).display !== "none";
  const canvas = document.querySelector<HTMLCanvasElement>(selectors.canvas);
  const rect = canvas?.getBoundingClientRect();
  const word = document.querySelector(selectors.wordText);
  return {
    matches: Object.fromEntries(
      Object.entries(selectors).map(([name, selector]) => [
        name,
        document.querySelectorAll(selector).length,
      ]),
    ),
    gameRootDisplayed: displayed(document.querySelector(selectors.gameRoot)),
    wrapperToolbarHidden:
      document.querySelector(selectors.wrapper)?.classList.contains(args.hiddenClass) ?? false,
    wordDescription: document.querySelector(selectors.wordDescription)?.textContent?.trim() ?? null,
    wordText: word?.textContent?.trim() ?? "",
    wordTextDisplayed: displayed(word),
    clock: document.querySelector(selectors.clock)?.textContent?.trim() ?? null,
    canvas:
      canvas && rect
        ? {
            width: canvas.width,
            height: canvas.height,
            cssWidth: Math.round(rect.width),
            cssHeight: Math.round(rect.height),
          }
        : null,
    blackSwatch: [...document.querySelectorAll(selectors.colors)].some(
      (element) => getComputedStyle(element).backgroundColor === args.black,
    ),
  };
}

/** Spec 01's blank check: `samples` pixels on an even grid, counting those not pure white. */
function sampleCanvas(args: { canvas: string; samples: number }) {
  const canvas = document.querySelector<HTMLCanvasElement>(args.canvas);
  const context = canvas?.getContext("2d");
  if (!canvas || !context) throw new Error("no canvas or 2D context");
  const { width, height } = canvas;
  const columns = Math.max(1, Math.round(Math.sqrt((args.samples * width) / height)));
  const rows = Math.max(1, Math.round(args.samples / columns));
  const data = context.getImageData(0, 0, width, height).data;
  let nonWhite = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = Math.floor(((column + 0.5) * width) / columns);
      const y = Math.floor(((row + 0.5) * height) / rows);
      const i = (y * width + x) * 4;
      if ([0, 1, 2, 3].some((channel) => data[i + channel] !== 255)) nonWhite++;
    }
  }
  return { samples: rows * columns, nonWhite };
}

/** Spec 02 §4: swallow capture errors for our reserved ids only; anything else calls through. */
function installPointerCaptureShim(firstReservedId: number): void {
  for (const method of ["setPointerCapture", "releasePointerCapture"] as const) {
    const original = Element.prototype[method];
    Element.prototype[method] = function (this: Element, pointerId: number) {
      if (pointerId < firstReservedId) return original.call(this, pointerId);
      try {
        original.call(this, pointerId);
      } catch {
        // A synthetic pointer: there is nothing to capture.
      }
    };
  }
}

/** One stroke with spec 02 §3's mapping and §4's event template, moves at least `gapMs` apart. */
async function drawStroke(args: {
  canvas: string;
  pointerId: number;
  path: Point[];
  gapMs: number;
}) {
  const canvas = document.querySelector<HTMLCanvasElement>(args.canvas);
  if (!canvas) throw new Error("no canvas");
  const rect = canvas.getBoundingClientRect();
  const send = (type: string, point: Point) =>
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: args.pointerId,
        pointerType: "mouse",
        isPrimary: true,
        button: type === "pointermove" ? -1 : 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: rect.left + ((point.x + 0.5) / canvas.width) * rect.width,
        clientY: rect.top + ((point.y + 0.5) / canvas.height) * rect.height,
        pressure: type === "pointerup" ? 0 : 0.5,
      }),
    );
  const [first, ...rest] = args.path;
  if (!first) throw new Error("empty path");
  const started = performance.now();
  send("pointerdown", first);
  const gaps: number[] = [];
  let last = performance.now();
  for (const point of rest) {
    while (performance.now() - last < args.gapMs) {
      await new Promise((resolve) => setTimeout(resolve, args.gapMs - (performance.now() - last)));
    }
    gaps.push(performance.now() - last);
    last = performance.now();
    send("pointermove", point);
  }
  send("pointerup", rest.at(-1) ?? first);
  return {
    moves: gaps.length,
    minGapMs: gaps.length ? Math.min(...gaps) : 0,
    durationMs: performance.now() - started,
  };
}

type Ink = { inked: number; total: number; inkColor: string | null; centerWhite: boolean };

/** How many of `points` have a non-white pixel within `reach` px; the color at the first one. */
function findInk(args: { canvas: string; points: Point[]; reach: number }): Ink {
  const canvas = document.querySelector<HTMLCanvasElement>(args.canvas);
  const context = canvas?.getContext("2d");
  if (!canvas || !context) throw new Error("no canvas or 2D context");
  const { width, height } = canvas;
  const data = context.getImageData(0, 0, width, height).data;
  const rgba = (x: number, y: number) =>
    [0, 1, 2, 3].map((channel) => data[(y * width + x) * 4 + channel] ?? 0);
  const white = (x: number, y: number) => rgba(x, y).every((value) => value === 255);
  let inked = 0;
  for (const { x, y } of args.points) {
    let found = false;
    for (let dy = -args.reach; dy <= args.reach && !found; dy++) {
      for (let dx = -args.reach; dx <= args.reach && !found; dx++) {
        const px = x + dx;
        const py = y + dy;
        found = px >= 0 && py >= 0 && px < width && py < height && !white(px, py);
      }
    }
    if (found) inked++;
  }
  const first = args.points[0];
  return {
    inked,
    total: args.points.length,
    inkColor:
      first && !white(first.x, first.y) ? `rgba(${rgba(first.x, first.y).join(", ")})` : null,
    centerWhite: white(Math.floor(width / 2), Math.floor(height / 2)),
  };
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error);
  return 1;
});
