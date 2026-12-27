// Live smoke test (T3.1, extended for T4.4–T4.6 and T5.2–T5.5 in docs/TASKS.md). Plays one turn on
// the real skribbl.io with the built extension: player A creates a private room with custom words
// only (Quick, Draw! categories, so the word is known to the API), player B runs AutoSketch with the
// switch ON and the brush on "auto", and draws its turn with nothing but the extension.
//
// Before the extension's start delay ends, the script selects the fill tool, a red swatch and a
// size other than the expected one on B's toolbar, so the drawing shows whether the extension's own
// selection (brush, black, the auto size of spec 03 §4: 10 on an 800 px canvas) took effect: black
// ink, lines about that wide, that preset selected, no flood fill.
//
// It also checks the switch's badge and icons, the welcome tab opened on install (T5.5) and the
// popup page after the turn (T5.2).
//
// Not part of `pnpm test`: it needs the network, opens two visible browser windows and takes about
// a minute. Run it with `pnpm --filter extension e2e:live` (builds the extension first; set
// WXT_API_BASE for an API other than production). Output goes to e2e/out/ (gitignored):
// canvas-A.png, canvas-B.png, page-A.png, page-B.png, welcome.png, popup.png and results.json.
// Exit code 1 if any verdict in results.json is false.
// E2E_CHANNEL=msedge runs it in Edge instead of Chrome.
// E2E_WORDS="cat,sun,tree" sets the custom words. The game asks for at least 10; E2E_PAD_WORDS=1
// repeats the list up to 10 entries.
// E2E_STORE_SHOTS=1 (T7.3) makes both windows 1280×800, draws at the natural speed (slower, so the
// drawing can be caught part-way) and writes the store screenshots to e2e/out/store/:
// - 1-drawing.png: B's page part-way through its drawing;
// - 2-popup.png: B's page after the turn, with the popup (on the default settings) laid over it at
//   the top right, where it opens;
// - 3-welcome.png: the welcome tab, scaled to fit 800 px high.
// The page's ad frames are hidden in B's window first, so no third-party ad is in the screenshots.
//
// It runs on Node's built-in type stripping, which keeps each function's source as written.
// Playwright sends the page and worker functions at the bottom to the browser as text, so each must
// be self-contained: no imports, no calls to other functions in this file.

import type { Settings, Status } from "@autosketch/shared";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page, type Worker } from "playwright";
// The package's index re-exports without file extensions, which Node can't load; this file has no
// runtime imports.
import { DEFAULT_SETTINGS } from "../../../packages/shared/src/settings.ts";
import { BADGE_ON_TEXT, iconPaths } from "../src/background/switch.ts";
import {
  BRUSH_SIZES,
  LOBBY_SELECTORS,
  SELECTORS,
  TOOL_INDEX,
  TOOLBAR_HIDDEN_CLASS,
} from "../src/skribbl/selectors.ts";

const SITE = "https://skribbl.io/";
const OUT_DIR = fileURLToPath(new URL("./out/", import.meta.url));
const EXTENSION_DIR = fileURLToPath(new URL("../.output/chrome-mv3/", import.meta.url));
const CHANNEL = process.env.E2E_CHANNEL ?? "chrome";
/** Quick, Draw! categories: whichever the game offers, the API has a drawing for it. */
const CUSTOM_WORDS = (process.env.E2E_WORDS ?? "cat,sun,tree")
  .split(",")
  .map((word) => word.trim())
  .filter((word) => word !== "");
/** The game's lobby asks for at least this many custom words (spec 02 §9). */
const GAME_MIN_WORDS = 10;
const PAD_WORDS = process.env.E2E_PAD_WORDS === "1";
const STORE_SHOTS = process.env.E2E_STORE_SHOTS === "1";
const STORE_DIR = `${OUT_DIR}store/`;
/** The Chrome Web Store's screenshot size (1280×800); otherwise the size the test has always used. */
const VIEWPORT = STORE_SHOTS ? { width: 1280, height: 800 } : { width: 1200, height: 800 };
const WORDS_FIELD = (
  PAD_WORDS
    ? Array.from(
        { length: Math.max(GAME_MIN_WORDS, CUSTOM_WORDS.length) },
        (_, i) => CUSTOM_WORDS[i % CUSTOM_WORDS.length],
      )
    : CUSTOM_WORDS
).join(", ");
/**
 * On purpose, not the extension's default (1–2.5 s): long enough for the script's toolbar clicks
 * (trusted ones wait for the toolbar to slide in) to land before the extension's own selection.
 */
const START_DELAY_MS = 8_000;
const B_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  enabled: true,
  drawingStyle: "simple", // live-m11.ts has the rich drawings
  speed: STORE_SHOTS ? "natural" : "fast",
  startDelayMs: [START_DELAY_MS, START_DELAY_MS],
};
const WAIT_AFTER_DRAWING_MS = 5_000;
const FINAL_STATUSES: readonly Status["kind"][] = [
  "done",
  "no-match",
  "no-time",
  "late-start",
  "aborted",
  "error",
];
/** As in spec 01's blank-canvas check. */
const BLANK_SAMPLES = 2_000;

type PlayerName = "A" | "B";
type Player = { name: PlayerName; page: Page };
type Phase = "setup" | "turn";
type ConsoleError = {
  player: PlayerName | "B service worker";
  phase: Phase;
  kind: "console" | "pageerror";
  text: string;
  source: string;
};
type TimedStatus = { atMs: number; status: Status | null };
/** What results.json holds. */
type Results = {
  date: string;
  browser: string;
  extension: { id: string; apiBase: string; shimInstalled: boolean; settings: Settings };
  /** The tab opened on install (T5.5), or null. */
  welcome: { url: string; shortcut: string | null } | null;
  /** Badge after switching ON; setIcon with our paths in real Chrome ("ok" or the error). */
  toolbarButton: { badge: string; setIconOn: string; setIconOff: string };
  inviteUrl: string;
  customWords: string[];
  /** What was typed in the lobby's custom words box. */
  customWordsField: string;
  /** The words offered to the drawers all came from customWords. */
  offeredFromList: boolean;
  firstDrawer: PlayerName;
  /** How A's turn was ended when A drew first: B guessed the word in the chat. */
  aTurn: { word: string; guessedByB: boolean } | null;
  wordsOfferedToB: string[];
  word: string;
  forced: boolean;
  /** B's state when its turn started (spec 02 §2 conditions all true). */
  turnState: PageState;
  canvasBeforeDrawing: { samples: number; nonWhite: number; blankWhite: boolean };
  /** Times from when the script saw B's turn start. */
  statusTimeline: TimedStatus[];
  preselect: Preselect;
  /** Untrusted events on B's toolbar and canvas (the extension's), from B's turn start. */
  extensionEvents: EventSummary;
  /** Spec 03 §4 for the canvas's width attribute, and the presets' icon scales, smallest first. */
  brush: {
    canvasWidth: number;
    expectedSize: number;
    expectedPreset: number;
    selectedPresets: number[];
    presetIconScales: (number | null)[];
  };
  /** The popup page, opened in a tab after the turn. */
  popup: { status: string; switchChecked: string | null; shortcut: string } | null;
  toolbar: { atTurnStart: Toolbar; afterPreselect: Toolbar; afterDrawing: Toolbar };
  inkAfter5s: Record<PlayerName, Ink>;
  verdict: {
    done: boolean;
    colorSelected: boolean;
    /** Exactly the expected preset has the game's `selected` class after drawing. */
    sizeSelected: boolean;
    /** The line width on both canvases is about the expected size. */
    lineWidth: boolean;
    /** The preset icons grow left to right, so preset index i is BRUSH_SIZES[i]. */
    presetsInOrder: boolean;
    brushNotFill: boolean;
    badgeOn: boolean;
    iconsLoad: boolean;
    welcomeOpened: boolean;
  };
  consoleErrors: ConsoleError[];
};

let phase: Phase = "setup";
const startedAt = Date.now();
const step = (text: string) =>
  console.log(`[${((Date.now() - startedAt) / 1000).toFixed(1).padStart(5)} s] ${text}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<number> {
  await access(join(EXTENSION_DIR, "manifest.json")).catch(() => {
    throw new Error(`no build in ${EXTENSION_DIR}: run pnpm --filter extension build`);
  });
  await mkdir(STORE_SHOTS ? STORE_DIR : OUT_DIR, { recursive: true });
  const errors: ConsoleError[] = [];
  const browserA = await chromium.launch({ channel: CHANNEL, headless: false });
  const profileB = await mkdtemp(join(tmpdir(), "autosketch-e2e-"));
  // Branded Chrome ignores --load-extension; it loads unpacked extensions over CDP instead.
  const contextB = await chromium.launchPersistentContext(profileB, {
    channel: CHANNEL,
    headless: false,
    viewport: VIEWPORT,
    args: ["--enable-unsafe-extension-debugging"],
    ignoreDefaultArgs: ["--disable-extensions"],
  });
  try {
    const cdp = await contextB.browser()!.newBrowserCDPSession();
    const { id: extensionId } = (await cdp.send("Extensions.loadUnpacked", {
      path: EXTENSION_DIR,
    })) as { id: string };
    const apiBase = await readApiBase();
    const worker = await serviceWorker(contextB, extensionId);
    const welcome = await checkWelcomeTab(contextB, extensionId);
    step(`welcome tab on install: ${welcome ? welcome.url : "none"}`);
    worker.on("console", (message) => {
      if (message.type() === "error") {
        errors.push({
          player: "B service worker",
          phase,
          kind: "console",
          text: message.text(),
          source: message.location().url,
        });
      }
    });
    step(
      `B loaded the extension ${extensionId} (API ${apiBase}); switch ON, brush auto, delay ${START_DELAY_MS} ms`,
    );
    await worker.evaluate(writeSettings, B_SETTINGS);
    await sleep(500); // the badge follows the settings change
    const toolbarButton = {
      badge: await worker.evaluate(readBadge),
      setIconOn: await worker.evaluate(trySetIcon, iconPaths(true)),
      setIconOff: await worker.evaluate(trySetIcon, iconPaths(false)),
    };
    await worker.evaluate(trySetIcon, iconPaths(true)); // back to what ON shows
    step(`toolbar button: ${JSON.stringify(toolbarButton)}`);

    const a = await openPlayer(await browserA.newContext({ viewport: VIEWPORT }), "A", errors);
    const b = await openPlayer(contextB, "B", errors);

    step("A creates a private room with custom words only");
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
    step(`custom words: "${WORDS_FIELD}"`);
    await a.page.fill(LOBBY_SELECTORS.customWords, WORDS_FIELD);
    await a.page.press(LOBBY_SELECTORS.customWords, "Tab"); // the game reads it on change
    await a.page.check(LOBBY_SELECTORS.customWordsOnly);

    step(`B opens skribbl.io and joins with ${inviteUrl}`);
    await b.page.goto(inviteUrl);
    const shimInstalled = await b.page.evaluate(() =>
      Object.getOwnPropertySymbols(Element.prototype.setPointerCapture)
        .map(String)
        .includes("Symbol(autosketch.pointer-capture-shim)"),
    );
    await b.page.fill(LOBBY_SELECTORS.nameInput, "AutoSketch B");
    await b.page.click(LOBBY_SELECTORS.play);
    await b.page.locator(SELECTORS.gameRoot).waitFor({ state: "visible", timeout: 60_000 });
    await a.page.waitForTimeout(1_000); // let A's lobby list B
    step(`B's status in the lobby: ${JSON.stringify(await worker.evaluate(readStatus))}`);

    step("A starts the game");
    await a.page.click(LOBBY_SELECTORS.startGame);
    let firstDrawer: PlayerName;
    try {
      firstDrawer = (await waitForWordChoice([a, b], 30_000)).name;
    } catch (error) {
      await a.page.screenshot({ path: `${OUT_DIR}page-A-no-start.png` });
      const said = await a.page.evaluate(() =>
        document.body.innerText
          .split("\n")
          .filter((line) => /word/i.test(line))
          .slice(0, 10),
      );
      step(`the game didn't start; lines on A's page about words: ${JSON.stringify(said)}`);
      throw error;
    }
    const offeredAll: string[] = [];
    let aTurn: Results["aTurn"] = null;
    if (firstDrawer === "A") {
      offeredAll.push(
        ...(await a.page.locator(LOBBY_SELECTORS.wordChoice).allTextContents()).map((w) =>
          w.trim(),
        ),
      );
      const word =
        (await a.page.locator(LOBBY_SELECTORS.wordChoice).first().textContent())?.trim() ?? "";
      step(`A is offered words first: A picks "${word}", B guesses it to end A's turn`);
      await a.page.locator(LOBBY_SELECTORS.wordChoice).first().click();
      await waitForTurn(a, 10_000);
      await b.page.fill(LOBBY_SELECTORS.chatInput, word);
      await b.page.press(LOBBY_SELECTORS.chatInput, "Enter");
      aTurn = { word, guessedByB: true };
      await waitForWordChoice([b], 40_000);
    }

    const choices = b.page.locator(LOBBY_SELECTORS.wordChoice);
    const offered = (await choices.allTextContents()).map((word) => word.trim());
    offeredAll.push(...offered);
    step(`B is offered ${offered.join(" / ")} and picks the first`);
    await choices.first().click();
    const turnState = await waitForTurn(b, 10_000);
    const turnSeenAt = Date.now();
    phase = "turn";
    await b.page.evaluate(recordUntrustedEvents, {
      toolbar: SELECTORS.toolbar,
      canvas: SELECTORS.canvas,
    });
    const statuses = pollStatus(worker, turnSeenAt);
    const word = turnState.wordText;
    const canvas = turnState.canvas;
    if (canvas === null) throw new Error("B has no canvas");
    const before = await b.page.evaluate(sampleCanvas, {
      canvas: SELECTORS.canvas,
      samples: BLANK_SAMPLES,
    });
    const atTurnStart = await b.page.evaluate(readToolbar, SELECTORS);
    step(
      `B's turn: "${word}", clock ${turnState.clock}, canvas ${canvas.width}×${canvas.height} ` +
        `(shown at ${canvas.cssWidth}×${canvas.cssHeight}), blank white: ${before.nonWhite === 0}`,
    );

    // Spec 03 §4, worked out here on its own: "auto" is 4 below a 600 px wide canvas, else 10.
    const expectedSize = canvas.width < 600 ? 4 : 10;
    const expectedPreset = BRUSH_SIZES.indexOf(expectedSize as (typeof BRUSH_SIZES)[number]);
    const wrongPreset = expectedPreset === 0 ? BRUSH_SIZES.length - 1 : 0;
    step(
      `during the start delay: select fill, red and size ${BRUSH_SIZES[wrongPreset]} on B's toolbar ` +
        `(expecting the extension to pick ${expectedSize})`,
    );
    const preselect = await preselectWrongControls(b.page, wrongPreset);
    const afterPreselect = await b.page.evaluate(readToolbar, SELECTORS);
    step(
      `preselected in ${Date.now() - turnSeenAt} ms after the turn: ${JSON.stringify(preselect)}`,
    );

    if (STORE_SHOTS) {
      // Off the palette, so its hover tooltip from the red click doesn't show.
      await b.page.mouse.move(VIEWPORT.width - 2, VIEWPORT.height - 2);
      const hidden = await b.page.evaluate(hideAll, LOBBY_SELECTORS.adFrames);
      step(`store screenshots: hid ${hidden} ad frame(s) in B's window`);
      const partWay = await statuses.drawingAt(0.3, 60_000);
      if (partWay) await b.page.screenshot({ path: `${STORE_DIR}1-drawing.png` });
      step(`store screenshot part-way through the drawing: ${partWay ? "taken" : "missed"}`);
    }
    const final = await statuses.final(60_000);
    step(`B's status: ${JSON.stringify(final)}; waiting ${WAIT_AFTER_DRAWING_MS / 1000} s`);
    await b.page.waitForTimeout(WAIT_AFTER_DRAWING_MS);
    statuses.stop();

    // Ads that loaded since are hidden too.
    if (STORE_SHOTS) await b.page.evaluate(hideAll, LOBBY_SELECTORS.adFrames);
    step("screenshots and pixel checks");
    for (const player of [a, b]) {
      await player.page
        .locator(SELECTORS.canvas)
        .screenshot({ path: `${OUT_DIR}canvas-${player.name}.png` });
      await player.page.screenshot({ path: `${OUT_DIR}page-${player.name}.png` });
    }
    const ink = {
      A: await a.page.evaluate(analyzeInk, SELECTORS.canvas),
      B: await b.page.evaluate(analyzeInk, SELECTORS.canvas),
    };
    const afterDrawing = await b.page.evaluate(readToolbar, SELECTORS);
    const extensionEvents = await b.page.evaluate(readUntrustedEvents);
    if (STORE_SHOTS) {
      // The popup as a user would see it: the default start delay, not the test's 8 s.
      await worker.evaluate(writeSettings, { ...DEFAULT_SETTINGS, enabled: true });
      await sleep(300);
    }
    const popup = await checkPopup(contextB, extensionId);
    step(`popup: ${JSON.stringify(popup)}`);
    if (STORE_SHOTS) {
      const context = await browserA.newContext({ viewport: VIEWPORT });
      const page = await context.newPage();
      await compose(
        page,
        [
          { path: `${OUT_DIR}page-B.png`, style: "inset:0;width:100%;height:100%" },
          {
            path: `${STORE_DIR}popup-content.png`,
            style:
              "top:8px;right:16px;border-radius:8px;" +
              "box-shadow:0 10px 32px rgba(0,0,0,.35),0 0 0 1px rgba(0,0,0,.12)",
          },
        ],
        `${STORE_DIR}2-popup.png`,
      );
      await compose(
        page,
        [
          {
            path: `${OUT_DIR}welcome.png`,
            style: "top:0;left:50%;height:100%;transform:translateX(-50%)",
          },
        ],
        `${STORE_DIR}3-welcome.png`,
      );
      await context.close();
      step(`store screenshots in ${STORE_DIR}`);
    }
    const selectedPresets = afterDrawing.sizes.flatMap((size, index) =>
      size.className.split(/\s+/).includes("selected") ? [index] : [],
    );
    const presetIconScales = afterDrawing.sizes.map((size) => size.iconScale);
    const lowered = CUSTOM_WORDS.map((w) => w.toLowerCase());

    const inkOk = (check: (value: Ink) => boolean) => check(ink.A) && check(ink.B);
    const results: Results = {
      date: new Date().toISOString(),
      browser: `${CHANNEL} ${contextB.browser()!.version()}`,
      extension: { id: extensionId, apiBase, shimInstalled, settings: B_SETTINGS },
      welcome,
      toolbarButton,
      inviteUrl,
      customWords: CUSTOM_WORDS,
      customWordsField: WORDS_FIELD,
      offeredFromList: offeredAll.every((w) => lowered.includes(w.toLowerCase())),
      firstDrawer,
      aTurn,
      wordsOfferedToB: offered,
      word,
      forced: lowered.includes(word.toLowerCase()),
      turnState,
      canvasBeforeDrawing: { ...before, blankWhite: before.nonWhite === 0 },
      statusTimeline: statuses.timeline,
      preselect,
      extensionEvents,
      brush: {
        canvasWidth: canvas.width,
        expectedSize,
        expectedPreset,
        selectedPresets,
        presetIconScales,
      },
      popup,
      toolbar: { atTurnStart, afterPreselect, afterDrawing },
      inkAfter5s: ink,
      verdict: {
        done: final?.kind === "done",
        // Black ink and none of the red that was selected.
        colorSelected: inkOk((i) => i.black > 0 && i.red === 0),
        sizeSelected: selectedPresets.length === 1 && selectedPresets[0] === expectedPreset,
        // Lines about the expected width, not the preset selected before.
        lineWidth: inkOk(
          (i) =>
            i.thicknessMedian >= expectedSize * 0.75 && i.thicknessMedian <= expectedSize * 1.5,
        ),
        presetsInOrder:
          presetIconScales.length === BRUSH_SIZES.length &&
          presetIconScales.every(
            (scale, i) =>
              scale !== null && (i === 0 || scale > (presetIconScales[i - 1] ?? Infinity)),
          ),
        // A flood fill would cover most of the canvas.
        brushNotFill: inkOk((i) => i.inkFraction > 0 && i.inkFraction < 0.5),
        badgeOn: toolbarButton.badge === BADGE_ON_TEXT,
        iconsLoad: toolbarButton.setIconOn === "ok" && toolbarButton.setIconOff === "ok",
        welcomeOpened: welcome !== null,
      },
      consoleErrors: errors,
    };
    await writeFile(`${OUT_DIR}results.json`, `${JSON.stringify(results, null, 2)}\n`);
    printSummary(results);
    return Object.values(results.verdict).every(Boolean) ? 0 : 1;
  } finally {
    await contextB.close();
    await browserA.close();
    await rm(profileB, { recursive: true, force: true }).catch(() => {});
  }
}

async function serviceWorker(context: BrowserContext, extensionId: string): Promise<Worker> {
  const ours = (worker: Worker) => worker.url().startsWith(`chrome-extension://${extensionId}/`);
  return (
    context.serviceWorkers().find(ours) ??
    (await context.waitForEvent("serviceworker", { predicate: ours, timeout: 10_000 }))
  );
}

/** The API origin the build asks permission for: the one its background fetches. */
async function readApiBase(): Promise<string> {
  const manifest = JSON.parse(await readFile(join(EXTENSION_DIR, "manifest.json"), "utf8")) as {
    host_permissions: string[];
  };
  return (
    manifest.host_permissions
      .find((origin) => !origin.includes("skribbl.io"))
      ?.replace(/\/\*$/, "") ?? "?"
  );
}

/** T5.5: installing opens welcome.html. Screenshots it, then closes it so B's game tab is in front. */
async function checkWelcomeTab(
  context: BrowserContext,
  extensionId: string,
): Promise<Results["welcome"]> {
  const url = `chrome-extension://${extensionId}/welcome.html`;
  const page =
    context.pages().find((p) => p.url() === url) ??
    (await context
      .waitForEvent("page", { predicate: (p) => p.url() === url, timeout: 5_000 })
      .catch(() => null));
  if (page === null) return null;
  await page.waitForLoadState();
  await sleep(300); // the shortcut is filled in from commands.getAll
  const shortcut = await page.locator("#shortcut").textContent();
  await page.screenshot({ path: `${OUT_DIR}welcome.png`, fullPage: true });
  await page.close();
  return { url, shortcut };
}

/** T5.2: the popup page, in a tab of its own, after the turn. */
async function checkPopup(context: BrowserContext, extensionId: string): Promise<Results["popup"]> {
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 360, height: 520 });
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent !== "…");
    await sleep(300);
    await page.screenshot({ path: `${OUT_DIR}popup.png`, fullPage: true });
    if (STORE_SHOTS) {
      // Only as tall as its content, as the real popup is.
      await page.setViewportSize({ width: 360, height: 100 });
      await page.screenshot({ path: `${STORE_DIR}popup-content.png`, fullPage: true });
    }
    return {
      status: (await page.locator("#status").textContent()) ?? "",
      switchChecked: await page.locator("#switch").getAttribute("aria-checked"),
      shortcut: (await page.locator("#shortcut").textContent()) ?? "",
    };
  } catch {
    return null;
  } finally {
    await page.close();
  }
}

/** T7.3: PNGs laid out on a white page of the store's screenshot size, saved as one PNG. */
async function compose(
  page: Page,
  layers: { path: string; style: string }[],
  out: string,
): Promise<void> {
  const images = await Promise.all(
    layers.map(
      async ({ path, style }) =>
        `<img style="position:absolute;${style}" src="data:image/png;base64,${(await readFile(path)).toString("base64")}">`,
    ),
  );
  await page.setContent(
    `<body style="margin:0;width:${VIEWPORT.width}px;height:${VIEWPORT.height}px;overflow:hidden;` +
      `position:relative;background:#fff">${images.join("")}</body>`,
  );
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  await page.screenshot({ path: out, clip: { x: 0, y: 0, ...VIEWPORT } });
}

async function openPlayer(
  context: BrowserContext,
  name: PlayerName,
  errors: ConsoleError[],
): Promise<Player> {
  const page = context.pages()[0] ?? (await context.newPage());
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

/** Polls B's status in session storage every 100 ms, keeping each change. */
function pollStatus(worker: Worker, since: number) {
  const timeline: TimedStatus[] = [];
  let running = true;
  const loop = (async () => {
    while (running) {
      let status: Status | null;
      try {
        status = await worker.evaluate(readStatus);
      } catch {
        break; // the browser closed
      }
      if (JSON.stringify(status) !== JSON.stringify(timeline.at(-1)?.status)) {
        timeline.push({ atMs: Date.now() - since, status });
      }
      await sleep(100);
    }
  })();
  return {
    timeline,
    /** Waits until B reports drawing at `progress` or more; false if the turn ended first. */
    async drawingAt(progress: number, timeoutMs: number): Promise<boolean> {
      for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(50)) {
        const last = timeline.at(-1)?.status;
        if (last?.kind === "drawing" && last.progress >= progress) return true;
        if (last && FINAL_STATUSES.includes(last.kind)) return false;
      }
      return false;
    },
    async final(timeoutMs: number): Promise<Status | null> {
      for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(100)) {
        const last = timeline.at(-1)?.status;
        if (last && FINAL_STATUSES.includes(last.kind)) return last;
      }
      return timeline.at(-1)?.status ?? null;
    },
    stop() {
      running = false;
      return loop;
    },
  };
}

type Preselect = {
  tool: string;
  color: string;
  size: string;
};

/**
 * Fill tool, the reddest swatch, the smallest size. A trusted click (as a user would) when the
 * control can take one within 2 s; otherwise the event the game reacts to, dispatched.
 */
async function preselectWrongControls(page: Page, sizeIndex: number): Promise<Preselect> {
  const press = async (
    selector: string,
    index: number,
    label: string,
    fallback: { type: string; init?: Record<string, unknown> },
  ) => {
    const control = page.locator(selector).nth(index);
    try {
      await control.click({ timeout: 2_000 });
      return `${label}: trusted click`;
    } catch (error) {
      await control.dispatchEvent(fallback.type, fallback.init);
      const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
      return `${label}: synthetic ${fallback.type} (trusted click failed: ${reason})`;
    }
  };
  const tool = await press(SELECTORS.tools, TOOL_INDEX.fill, "fill", { type: "click" });
  const red = await page.evaluate(findReddestSwatch, SELECTORS.colors);
  const color = await press(SELECTORS.colors, red.index, red.color, {
    type: "pointerdown",
    init: { button: 0, buttons: 1, isPrimary: true },
  });
  // The size presets may sit in a menu: open it first if the preset isn't showing.
  const preset = page.locator(SELECTORS.sizes).nth(sizeIndex);
  if (!(await preset.isVisible())) {
    const shown = page.locator(SELECTORS.sizes).filter({ visible: true }).first();
    if (await shown.isVisible()) await shown.click({ timeout: 2_000 }).catch(() => {});
  }
  const size = await press(SELECTORS.sizes, sizeIndex, `size ${BRUSH_SIZES[sizeIndex]}`, {
    type: "click",
  });
  return { tool, color, size };
}

/** The game picks the first drawer, so watch the players for the word choice. */
async function waitForWordChoice(players: Player[], timeoutMs: number): Promise<Player> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(250)) {
    for (const player of players) {
      if (await player.page.locator(LOBBY_SELECTORS.wordChoice).first().isVisible()) return player;
    }
  }
  throw new Error(`no player was offered words within ${timeoutMs / 1000} s`);
}

/** Polls until spec 02 §2's three conditions hold for this player. */
async function waitForTurn(player: Player, timeoutMs: number): Promise<PageState> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(100)) {
    const state = await player.page.evaluate(readPageState, {
      selectors: SELECTORS,
      hiddenClass: TOOLBAR_HIDDEN_CLASS,
    });
    if (
      state.gameRootDisplayed &&
      !state.wrapperToolbarHidden &&
      state.wordTextDisplayed &&
      state.wordText !== ""
    ) {
      return state;
    }
  }
  throw new Error(`${player.name} picked a word but spec 02 §2 never saw the turn start`);
}

function printSummary(results: Results): void {
  console.log("\n=== Results");
  console.log(
    `word "${results.word}" (forced by custom words: ${results.forced}); first drawer ${results.firstDrawer}` +
      (results.aTurn ? `, A's turn ended by B guessing "${results.aTurn.word}"` : ""),
  );
  console.log(
    `extension ${results.extension.id}, shim installed: ${results.extension.shimInstalled}`,
  );
  console.log("status timeline (ms from B's turn start):");
  for (const { atMs, status } of results.statusTimeline) {
    console.log(`   ${String(atMs).padStart(6)}  ${JSON.stringify(status)}`);
  }
  const events = results.extensionEvents;
  console.log(
    `extension events: toolbar ${events.toolbar.map((e) => `${e.type}@${e.atMs}`).join(", ") || "none"}; ` +
      `canvas ${events.canvasCounts.pointerdown ?? 0} down / ${events.canvasCounts.pointermove ?? 0} move / ` +
      `${events.canvasCounts.pointerup ?? 0} up, first at ${events.firstCanvasAtMs} ms`,
  );
  for (const name of ["A", "B"] as const) {
    const ink = results.inkAfter5s[name];
    console.log(
      `${name} canvas: ink ${(ink.inkFraction * 100).toFixed(2)}% (black ${ink.black}, red ${ink.red}, ` +
        `other ${ink.other}), line width ~${ink.thicknessMedian} px`,
    );
  }
  const { brush } = results;
  console.log(
    `brush: canvas width ${brush.canvasWidth} → auto ${brush.expectedSize} (preset ${brush.expectedPreset}); ` +
      `selected preset(s) ${JSON.stringify(brush.selectedPresets)} = ` +
      `${brush.selectedPresets.map((i) => BRUSH_SIZES[i]).join(", ")}; preset icon scales ${JSON.stringify(brush.presetIconScales)}`,
  );
  console.log(
    `custom words "${results.customWordsField}"; offered ${JSON.stringify(results.wordsOfferedToB)}, all from the list: ${results.offeredFromList}`,
  );
  console.log(
    `toolbar button ${JSON.stringify(results.toolbarButton)}; welcome ${JSON.stringify(results.welcome)}`,
  );
  console.log(`popup ${JSON.stringify(results.popup)}`);
  console.log(`verdict: ${JSON.stringify(results.verdict)}`);
  const fromUs = results.consoleErrors.filter((e) =>
    /chrome-extension:\/\/|^B service worker$/.test(`${e.source} ${e.player}`),
  );
  console.log(
    `console errors: ${results.consoleErrors.length} in all, ${fromUs.length} from the extension`,
  );
  for (const e of fromUs)
    console.log(`   ${e.player} ${e.phase} ${e.kind}: ${e.text} (${e.source})`);
  console.log(`\nfiles in ${OUT_DIR}`);
}

// ---- Page and worker functions: run in the browser, so self-contained (see the note at the top). ----

/** The service worker's `chrome`, for the two calls the worker functions make. */
declare const chrome: {
  storage: {
    sync: { set(items: Record<string, unknown>): Promise<void> };
    session: { get(key: string): Promise<Record<string, unknown>> };
  };
  action: {
    getBadgeText(details: object): Promise<string>;
    setIcon(details: { path: Record<string, string> }): Promise<void>;
  };
};

function readBadge(): Promise<string> {
  return chrome.action.getBadgeText({});
}

/** "ok", or the error: showSwitch drops failures, so a wrong path would go unseen otherwise. */
async function trySetIcon(path: Record<string, string>): Promise<string> {
  try {
    await chrome.action.setIcon({ path });
    return "ok";
  } catch (error) {
    return String(error);
  }
}

/** Hides what `selector` matches (visibility, so the layout doesn't move); returns how many. */
function hideAll(selector: string): number {
  const elements = document.querySelectorAll<HTMLElement>(selector);
  for (const element of elements) element.style.visibility = "hidden";
  return elements.length;
}

function writeSettings(settings: Settings): Promise<void> {
  return chrome.storage.sync.set({ settings });
}

async function readStatus(): Promise<Status | null> {
  const { status } = await chrome.storage.session.get("status");
  return (status as Status | undefined) ?? null;
}

type PageState = {
  gameRootDisplayed: boolean;
  wrapperToolbarHidden: boolean;
  wordText: string;
  wordTextDisplayed: boolean;
  clock: string | null;
  canvas: { width: number; height: number; cssWidth: number; cssHeight: number } | null;
};

function readPageState(args: { selectors: typeof SELECTORS; hiddenClass: string }): PageState {
  const { selectors } = args;
  const displayed = (element: Element | null) =>
    element !== null && getComputedStyle(element).display !== "none";
  const canvas = document.querySelector<HTMLCanvasElement>(selectors.canvas);
  const rect = canvas?.getBoundingClientRect();
  const word = document.querySelector(selectors.wordText);
  return {
    gameRootDisplayed: displayed(document.querySelector(selectors.gameRoot)),
    wrapperToolbarHidden:
      document.querySelector(selectors.wrapper)?.classList.contains(args.hiddenClass) ?? false,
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

function findReddestSwatch(selector: string): { index: number; color: string } {
  let best = { index: 0, color: "", score: -Infinity };
  document.querySelectorAll(selector).forEach((element, index) => {
    const color = getComputedStyle(element).backgroundColor;
    const [r = 0, g = 0, b = 0] = (color.match(/\d+/g) ?? []).map(Number);
    const score = r - (g + b) / 2;
    if (score > best.score) best = { index, color, score };
  });
  return { index: best.index, color: best.color };
}

type Toolbar = {
  tools: { className: string; visible: boolean }[];
  /** `iconScale`: the preset icon's background-size in %, which grows with the size. */
  sizes: { className: string; visible: boolean; html: string; iconScale: number | null }[];
  /** Background colors of elements in the toolbar whose id or class says "preview". */
  previews: { id: string; className: string; backgroundColor: string }[];
};

function readToolbar(selectors: typeof SELECTORS): Toolbar {
  const visible = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden";
  };
  const toolbar = document.querySelector(selectors.toolbar);
  return {
    tools: [...document.querySelectorAll(selectors.tools)].map((element) => ({
      className: element.className,
      visible: visible(element),
    })),
    sizes: [...document.querySelectorAll(selectors.sizes)].map((element) => {
      const icon = element.querySelector<HTMLElement>("*");
      const scale = icon
        ? parseFloat(icon.style.backgroundSize || getComputedStyle(icon).backgroundSize)
        : NaN;
      return {
        className: element.className,
        visible: visible(element),
        html: element.outerHTML.slice(0, 200),
        iconScale: Number.isFinite(scale) ? scale : null,
      };
    }),
    previews: [...(toolbar?.querySelectorAll("[id*='preview'], [class*='preview']") ?? [])].map(
      (element) => ({
        id: element.id,
        className: element.className,
        backgroundColor: getComputedStyle(element).backgroundColor,
      }),
    ),
  };
}

type EventSummary = {
  toolbar: { type: string; target: string; atMs: number }[];
  canvasCounts: Record<string, number>;
  firstCanvasAtMs: number | null;
  lastCanvasAtMs: number | null;
  pointerIds: number[];
};

/** Logs untrusted (synthetic) events on the toolbar and canvas, from now on. */
function recordUntrustedEvents(args: { toolbar: string; canvas: string }): void {
  const log: { type: string; target: string; atMs: number; pointerId: number | null }[] = [];
  const start = performance.now();
  for (const type of ["click", "pointerdown", "pointermove", "pointerup"]) {
    window.addEventListener(
      type,
      (event) => {
        if (event.isTrusted || !(event.target instanceof Element)) return;
        const target = event.target.closest(args.canvas)
          ? "canvas"
          : event.target.closest(args.toolbar)
            ? `${event.target.tagName.toLowerCase()}.${String(event.target.className).replace(/\s+/g, ".")}`
            : null;
        if (target === null) return;
        log.push({
          type,
          target,
          atMs: Math.round(performance.now() - start),
          pointerId: event instanceof PointerEvent ? event.pointerId : null,
        });
      },
      true,
    );
  }
  Object.assign(window, { __autosketchE2eLog: log });
}

function readUntrustedEvents(): EventSummary {
  const log =
    (
      window as unknown as {
        __autosketchE2eLog?: {
          type: string;
          target: string;
          atMs: number;
          pointerId: number | null;
        }[];
      }
    ).__autosketchE2eLog ?? [];
  const canvas = log.filter((event) => event.target === "canvas");
  const counts: Record<string, number> = {};
  for (const event of canvas) counts[event.type] = (counts[event.type] ?? 0) + 1;
  return {
    toolbar: log
      .filter((event) => event.target !== "canvas")
      .map(({ type, target, atMs }) => ({ type, target, atMs })),
    canvasCounts: counts,
    firstCanvasAtMs: canvas[0]?.atMs ?? null,
    lastCanvasAtMs: canvas.at(-1)?.atMs ?? null,
    pointerIds: [...new Set(canvas.map((event) => event.pointerId ?? -1))],
  };
}

type Ink = {
  inkFraction: number;
  /** Pixels by color: near black, red-ish, anything else that isn't white. */
  black: number;
  red: number;
  other: number;
  /** Median over sampled ink pixels of min(horizontal run, vertical run): about the line width. */
  thicknessMedian: number;
};

function analyzeInk(selector: string): Ink {
  const canvas = document.querySelector<HTMLCanvasElement>(selector);
  const context = canvas?.getContext("2d");
  if (!canvas || !context) throw new Error("no canvas or 2D context");
  const { width, height } = canvas;
  const data = context.getImageData(0, 0, width, height).data;
  const ink = new Uint8Array(width * height);
  let black = 0;
  let red = 0;
  let other = 0;
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4] ?? 255;
    const g = data[i * 4 + 1] ?? 255;
    const b = data[i * 4 + 2] ?? 255;
    if (r === 255 && g === 255 && b === 255) continue;
    if (Math.max(r, g, b) < 80) black++;
    else if (r > 150 && g < 110 && b < 110) red++;
    else other++;
    // Edges are anti-aliased grey: count a pixel as line only if it is mostly dark.
    if ((r + g + b) / 3 < 128 || (r > 150 && g < 110 && b < 110)) ink[i] = 1;
  }
  const horizontal = new Uint16Array(width * height);
  const vertical = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width;) {
      if (!ink[y * width + x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < width && ink[y * width + end]) end++;
      for (let k = x; k < end; k++) horizontal[y * width + k] = end - x;
      x = end;
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height;) {
      if (!ink[y * width + x]) {
        y++;
        continue;
      }
      let end = y;
      while (end < height && ink[end * width + x]) end++;
      for (let k = y; k < end; k++) vertical[k * width + x] = end - y;
      y = end;
    }
  }
  const runs: number[] = [];
  for (let i = 0; i < width * height; i += 7) {
    if (ink[i]) runs.push(Math.min(horizontal[i] ?? 0, vertical[i] ?? 0));
  }
  runs.sort((p, q) => p - q);
  return {
    inkFraction: (black + red + other) / (width * height),
    black,
    red,
    other,
    thicknessMedian: runs[Math.floor(runs.length / 2)] ?? 0,
  };
}

// Exit explicitly: nothing the script started may keep it running once main() is over.
process.exit(
  await main().catch((error: unknown) => {
    console.error(error);
    return 1;
  }),
);
