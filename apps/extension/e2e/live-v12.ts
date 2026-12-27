// Live check for v1.2 (T9.7 in docs/TASKS.md; spec 06 §3's v1.2 lines): "Draw another" (spec 01,
// spec 05 §5). Two games on the real skribbl.io, in private rooms: player A in a plain browser,
// player B with the built extension.
//
// What a canvas shows is compared with the drawings the API has for the word: each is fitted as the
// extension fits it, and the best match says which one is there and whether anything else is.
//
// Game 1, Normal mode, custom words only. B's turns, in the order the offers allow:
// - "several", an icon word with 3 or more pictures: the first is drawn; a click on the button clears
//   both canvases once and draws the next one; the shortcut's command draws the one after;
// - "quickdraw", on Natural: a click in the middle of the drawing, and only the new drawing is left;
//   later, with under 10 s left, a press leaves the canvas alone and the button says so;
// - "single", an icon word with one picture: the button says so, and neither it nor the command does
//   anything. Then the switch goes OFF: the button goes away and nobody listens for the command;
// - the turn after that, still OFF: no button, nothing drawn.
// A guesses B's word each time, after the last drawing.
// Game 2, Combination mode: a click draws both words again, side by side.
//
// Playwright's key presses don't reach the browser's own shortcuts, so the command is sent to the
// extension's listener (`chrome.commands.onCommand`) from its service worker.
//
// Not part of `pnpm test`: it needs the network and opens two browser windows for about 5 minutes.
// Run it against a local API built from this checkout:
//   1. pnpm --filter api build, then `next start --port 3001` in apps/api;
//   2. WXT_API_BASE=http://localhost:3001 pnpm --filter extension e2e:v12 (builds the extension).
// Output goes to e2e/out/v12/ (gitignored): a PNG per step and results.json. Exit code 1 if any
// verdict is false.
import type { AllDrawingsResponse, Point, QDDrawing, Settings, Status } from "@autosketch/shared";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Page, Worker } from "playwright";
// The package's index re-exports without file extensions, which Node can't load.
import { LATE_START_MIN_SECONDS, parseClockSeconds } from "../../../packages/shared/src/canvas.ts";
import { DEFAULT_SETTINGS } from "../../../packages/shared/src/settings.ts";
import { fitStrokes } from "../../../packages/shared/src/strokes/fit.ts";
import {
  ACTION_INDEX,
  COMBINATION_JOINER,
  LOBBY_SELECTORS,
  SELECTORS,
  WORD_MODES,
} from "../src/skribbl/selectors.ts";
import {
  CHANNEL,
  exactText,
  guess,
  guessVariants,
  installProbe,
  openBrowsers,
  openPlayer,
  playOthersTurn,
  pollStatus,
  readApiBase,
  readProbe,
  readStatus,
  setUpRoom,
  SETTLE_MS,
  sleep,
  step,
  waitForTurn,
  waitForWordChoice,
  writeSettings,
  type ConsoleError,
  type Player,
} from "./live-lib.ts";

/** Emptied at the start of each run, so no shot from an earlier run is left in it. */
const OUT_DIR = fileURLToPath(new URL("./out/v12/", import.meta.url));

type Plan = "several" | "quickdraw" | "single";
/** 10 entries, the game's minimum (spec 02 §9). Checked against the API before the games start. */
const WORDS: Record<Plan, readonly string[]> = {
  several: ["avocado", "anchor", "ghost", "volcano"],
  quickdraw: ["cat", "bicycle", "lighthouse"],
  single: ["moose", "kettle", "bagpipes"],
};
const ALL_WORDS = Object.values(WORDS).flat();
/** "single" ends with the switch OFF, so it goes last if the offers allow. */
const PLANS: readonly Plan[] = ["several", "quickdraw", "single"];
/** One turn per plan, the OFF one, and one of slack. */
const GAME1_ROUNDS = 5;
/** Long enough for three drawings, short enough to wait for its last seconds. */
const DRAW_TIME = "40";
/** Simple drawings, as in v1.2: they are compared with the outlines. live-m11.ts has the rich ones. */
const B_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  enabled: true,
  drawingStyle: "simple",
  speed: "fast",
};
/** Slow enough to press in the middle of a drawing. */
const NATURAL: Settings = { ...B_SETTINGS, speed: "natural" };
/** The button's host element (spec 05 §5). */
const BUTTON = "#autosketch-draw-another";
/** For `logClicks`. */
const CLICKABLE = { button: BUTTON, actions: SELECTORS.actions, clear: ACTION_INDEX.clear };
/** The keyboard command's name in the manifest (spec 05 §1). */
const COMMAND = "draw-another";
/** How long nothing may happen after a press that must do nothing. */
const QUIET_MS = 1_500;
/** Pixels: ink this far from a drawing's lines still belongs to it (half the brush, and simplifying). */
const INK_REACH = 12;
/** Pixels: how far from its line a drawing's ink may be. */
const LINE_REACH = 8;
/** Share of the lines that have ink, and of the ink that is on the lines, for "this drawing alone". */
const MATCHES = 0.95;

type ButtonState = {
  text: string;
  disabled: boolean;
  inBar: boolean;
  /** What it overlaps in the bar, by element. */
  overlaps: string[];
  chatHasFocus: boolean;
};
type Canvas = { width: number; height: number; ink: Uint8Array };
/** The drawing a canvas shows: the word's best-matching one, and how well it matches (0 to 1). */
type Shown = { id: string; match: number };
/** A click the page got, on our button or on the game's Clear. */
type Click = { on: "button" | "clear"; at: number };
/** One moment of B's turn: what both canvases show, the button and the turn's clears so far. */
type Look = {
  shot: string;
  A: Shown[];
  B: Shown[];
  button: ButtonState | null;
  clears: number;
};
type PressTimes = {
  /** The test's own part: until the page got its click. Null for the shortcut's command. */
  toPageMs: number | null;
  /** From the page's click, or from sending the command. */
  toClearMs: number | null;
  toDoneMs: number;
};
type TurnBase = { plan: string; word: string; guessedInChat: boolean };
type SeveralTurn = TurnBase & {
  pictures: string[];
  first: Look;
  clicked: Look & PressTimes;
  command: Look & PressTimes;
};
type QuickDrawTurn = TurnBase & {
  /** The drawing under way when the button was pressed, and how far it was. */
  pressedDuring: Shown & { progress: number };
  after: Look & PressTimes;
  secondsLeft: number;
  late: Look;
  unchanged: boolean;
};
type SingleTurn = TurnBase & {
  look: Look;
  unchanged: boolean;
  /** GET_DRAWING messages after the two presses. */
  requests: number;
  off: { buttonGoneMs: number | null; listening: boolean; unchanged: boolean };
};
type OffTurn = TurnBase & {
  buttonSeen: boolean;
  blank: boolean;
  messages: string[];
  final: Status | null;
};
type CombinationTurn = TurnBase & { first: Look; clicked: Look & PressTimes };

let phase = "setup";
const currentPhase = () => phase;

async function main(): Promise<number> {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const apiBase = await readApiBase();
  const health = (await (await fetch(`${apiBase}/api/health`)).json()) as Record<string, unknown>;
  step(`API ${apiBase}: ${JSON.stringify(health)}`);
  const drawings = await readDrawings(apiBase);
  const wordsAsPlanned =
    WORDS.several.every((word) => (drawings.get(word)?.length ?? 0) >= 3) &&
    WORDS.quickdraw.every((word) => drawings.get(word)?.length === 30) &&
    WORDS.single.every((word) => drawings.get(word)?.length === 1);
  if (!wordsAsPlanned) {
    const counts = ALL_WORDS.map((word) => `${word} ${drawings.get(word)?.length ?? 0}`);
    throw new Error(`the API has other numbers of drawings than planned: ${counts.join(", ")}`);
  }

  const errors: ConsoleError[] = [];
  const readbackWarnings: string[] = [];
  const browsers = await openBrowsers(B_SETTINGS, errors, currentPhase);
  const { contextA, contextB, extensionId, worker } = browsers;
  const open = async (name: "A" | "B"): Promise<Player> => {
    const player = await openPlayer(name === "A" ? contextA : contextB, name, errors, currentPhase);
    player.page.on("console", (message) => {
      if (/willReadFrequently/.test(message.text())) readbackWarnings.push(name);
    });
    return player;
  };
  const table = (a: Player, b: Player): Table => ({ a, b, worker, drawings });
  try {
    const popup = await readPopup(contextB, extensionId);
    step(`popup: ${JSON.stringify(popup)}`);

    // ---- Game 1: Normal mode.
    phase = "game 1";
    const a = await open("A");
    const b = await open("B");
    await setUpRoom(a, b, ALL_WORDS, {
      mode: WORD_MODES.normal,
      rounds: String(GAME1_ROUNDS),
      drawTime: DRAW_TIME,
    });
    let several: SeveralTurn | null = null;
    let quickdraw: QuickDrawTurn | null = null;
    let single: SingleTurn | null = null;
    let off: OffTurn | null = null;
    /** Moments the button was in a page where it must not be. */
    const strays: string[] = [];
    let offNext = false;
    for (let turn = 0; several === null || quickdraw === null || single === null || off === null;) {
      const drawer = await waitForWordChoice([a, b], 120_000);
      if ((await readButton(b.page)) !== null) strays.push(`B, while ${drawer.name} chooses`);
      if (drawer.name === "A") {
        await playOthersTurn(a, b, false);
        if ((await readButton(b.page)) !== null) strays.push("B, after A's turn");
        continue;
      }
      if (++turn > GAME1_ROUNDS) throw new Error("game 1 ran out of B's turns");
      const at = table(a, b);
      if (offNext) {
        off = await playOffTurn(at);
        offNext = false;
        await worker.evaluate(writeSettings, B_SETTINGS);
        step("B's switch back ON");
        continue;
      }
      const wanted = PLANS.filter((plan) => ({ several, quickdraw, single })[plan] === null);
      const offered = await readOffered(b.page);
      const plan = wanted.find((p) => offered.some((word) => WORDS[p].includes(word)));
      const word = offered.find((w) => plan !== undefined && WORDS[plan].includes(w));
      step(
        `B is offered ${offered.join(" / ")}; picks "${word ?? offered[0]}" (${plan ?? "nothing wanted"})`,
      );
      if (plan === "several") several = await playSeveral(at, word ?? "");
      else if (plan === "quickdraw") quickdraw = await playQuickDraw(at, word ?? "");
      else if (plan === "single") {
        single = await playSingle(at, word ?? "");
        offNext = true;
      } else {
        await pick(b, offered[0] ?? "");
        await guess(a, b, [offered[0] ?? ""]);
      }
      if ((await readButton(a.page)) !== null) strays.push("A");
    }

    // ---- Game 2: Combination mode, on new pages, until B's first turn is over.
    phase = "game 2";
    await a.page.close();
    await b.page.close();
    const a2 = await open("A");
    const b2 = await open("B");
    await setUpRoom(a2, b2, ALL_WORDS, {
      mode: WORD_MODES.combination,
      rounds: "2",
      drawTime: DRAW_TIME,
    });
    while ((await waitForWordChoice([a2, b2], 120_000)).name === "A") {
      await playOthersTurn(a2, b2, true);
    }
    const combination = await playCombination(table(a2, b2));

    // ---- Verdicts.
    phase = "after games";
    const alone = (shown: readonly Shown[], ids: readonly string[]) =>
      shown.length === ids.length &&
      shown.every(({ id, match }, i) => id === ids[i] && match >= MATCHES);
    const both = (look: Look, ...ids: string[]) => alone(look.A, ids) && alone(look.B, ids);
    const anyAlone = (look: Look) =>
      [...look.A, ...look.B].every(({ match }) => match >= MATCHES) &&
      look.A.every(({ id }, i) => id === look.B[i]?.id);
    const says = (look: Look, text: string, disabled: boolean) =>
      look.button?.text === text && look.button.disabled === disabled;
    const placed = [several.first, quickdraw.late, single.look, combination.first].every(
      ({ button }) => button !== null && button.inBar && button.overlaps.length === 0,
    );
    const extensionErrors = errors.filter(
      (error) => error.source.startsWith("chrome-extension://") || /autosketch/i.test(error.text),
    );
    const verdict = {
      popupShowsShortcut: popup.shortcut === popup.registered && popup.shortcut !== "",
      firstPictureFirst: both(several.first, several.pictures[0] ?? ""),
      buttonReady: says(several.first, "Draw another", false),
      buttonPlaced: placed,
      buttonOnlyOnBsTurn: strays.length === 0,
      clickDrawsTheNext:
        both(several.clicked, several.pictures[1] ?? "") && several.clicked.clears === 1,
      clickKeepsTheFocus: several.clicked.button?.chatHasFocus === true,
      commandDrawsTheOneAfter:
        both(several.command, several.pictures[2] ?? "") && several.command.clears === 2,
      midDrawingOnlyTheNew:
        quickdraw.pressedDuring.progress < 0.95 &&
        anyAlone(quickdraw.after) &&
        quickdraw.after.clears === 1 &&
        quickdraw.after.B[0]?.id !== quickdraw.pressedDuring.id,
      lateSaysSo:
        quickdraw.secondsLeft < LATE_START_MIN_SECONDS &&
        quickdraw.unchanged &&
        quickdraw.late.clears === 1 &&
        says(quickdraw.late, "Not enough time", true),
      onlyOneSaysSo:
        anyAlone(single.look) &&
        says(single.look, "No other drawing", true) &&
        single.look.button?.chatHasFocus === true &&
        single.unchanged &&
        single.requests === 0 &&
        single.look.clears === 0,
      offTakesItAway:
        single.off.buttonGoneMs !== null && !single.off.listening && single.off.unchanged,
      offTurnNothing: !off.buttonSeen && off.blank && off.messages.length === 0,
      combinationDrawsBothAgain:
        anyAlone(combination.first) &&
        anyAlone(combination.clicked) &&
        combination.clicked.clears === 1 &&
        combination.clicked.B.some(({ id }, i) => id !== combination.first.B[i]?.id),
      guessesTaken: [several, quickdraw, single, off, combination].every((t) => t.guessedInChat),
      noExtensionErrors: extensionErrors.length === 0,
    };
    const results = {
      date: new Date().toISOString(),
      browser: `${CHANNEL} ${contextB.browser()!.version()}`,
      extension: { id: extensionId, apiBase, settings: B_SETTINGS },
      health,
      popup,
      several,
      quickdraw,
      single,
      off,
      combination,
      strays,
      readbackWarnings,
      consoleErrors: errors,
      verdict,
    };
    await writeFile(`${OUT_DIR}results.json`, `${JSON.stringify(results, null, 2)}\n`);
    console.log("\n=== Verdict");
    for (const [name, ok] of Object.entries(verdict))
      console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
    console.log(
      `console errors: ${errors.length} (from the extension: ${extensionErrors.length}); ` +
        `readback warnings: ${readbackWarnings.length}`,
    );
    console.log(`output: ${OUT_DIR}`);
    return Object.values(verdict).every(Boolean) ? 0 : 1;
  } finally {
    await browsers.close();
  }
}

// ---- Turns.

type Table = {
  a: Player;
  b: Player;
  worker: Worker;
  /** Per word, its drawings in "Draw another"'s order for an icon word. */
  drawings: ReadonlyMap<string, readonly QDDrawing[]>;
};

/** B clicks the offered word, with the chat box focused, as while typing; its turn has started. */
async function pick({ page }: Player, word: string): Promise<void> {
  await page.evaluate(logClicks, CLICKABLE);
  await page
    .locator(SELECTORS.wordChoice)
    .filter({ visible: true })
    .filter({ hasText: exactText(word) })
    .first()
    .click();
  await waitForTurn({ name: "B", page }, 10_000);
  await page.focus(LOBBY_SELECTORS.chatInput);
}

/** Picks the word, and waits until its first drawing is done and A has it. */
async function drawFirst(table: Table, word: string): Promise<Status | null> {
  const before = await table.worker.evaluate(readStatus);
  const statuses = pollStatus(table.worker, Date.now());
  await pick(table.b, word);
  const final = await statuses.final(30_000, before);
  await statuses.stop();
  await sleep(SETTLE_MS);
  return final;
}

/** Runs `press`, and waits until the drawing it starts is done and A has it. */
async function drawAgain(table: Table, press: () => Promise<unknown>): Promise<PressTimes> {
  const before = await table.worker.evaluate(readStatus);
  const earlier = (await table.b.page.evaluate(readClicks)).length;
  const pressedAt = Date.now();
  const statuses = pollStatus(table.worker, pressedAt);
  await press();
  const final = await statuses.final(30_000, before);
  const doneAt = Date.now();
  await statuses.stop();
  if (final?.kind !== "done") throw new Error(`the press ended with ${JSON.stringify(final)}`);
  const clicks = (await table.b.page.evaluate(readClicks)).slice(earlier);
  const click = clicks.find(({ on }) => on === "button");
  const clear = clicks.find(({ on }) => on === "clear");
  const from = click?.at ?? pressedAt;
  await sleep(SETTLE_MS);
  return {
    toPageMs: click === undefined ? null : click.at - pressedAt,
    toClearMs: clear === undefined ? null : clear.at - from,
    toDoneMs: doneAt - from,
  };
}

async function playSeveral(table: Table, word: string): Promise<SeveralTurn> {
  const { a, b, worker } = table;
  await drawFirst(table, word);
  const first = await look(table, [word], "several-1-first");
  const clickTimes = await drawAgain(table, () => b.page.locator(`${BUTTON} button`).click());
  const clicked = { ...(await look(table, [word], "several-2-clicked")), ...clickTimes };
  const commandTimes = await drawAgain(table, () => worker.evaluate(pressCommand, COMMAND));
  const command = { ...(await look(table, [word], "several-3-command")), ...commandTimes };
  const { inChat } = await guess(a, b, [word]);
  const pictures = (table.drawings.get(word) ?? []).map(({ id }) => id);
  return { plan: "several", word, pictures, first, clicked, command, guessedInChat: inChat };
}

async function playQuickDraw(table: Table, word: string): Promise<QuickDrawTurn> {
  const { a, b, worker } = table;
  await worker.evaluate(writeSettings, NATURAL);
  await pick(b, word);
  let progress = 0;
  for (const deadline = Date.now() + 15_000; progress < 0.3; await sleep(30)) {
    if (Date.now() > deadline) throw new Error(`"${word}" didn't start to draw`);
    const status = await worker.evaluate(readStatus);
    if (status?.kind === "drawing") progress = status.progress;
  }
  const partial = await readCanvas(b.page);
  const times = await drawAgain(table, () => b.page.locator(`${BUTTON} button`).click());
  const after = { ...(await look(table, [word], "quickdraw-1-after")), ...times };
  await worker.evaluate(writeSettings, B_SETTINGS);
  // The ink so far is only part of the drawing, so only its share on the drawing's lines counts.
  const under = best(partial, table.drawings.get(word) ?? [], (m) => m.inkOnLines);
  step(`pressed at ${progress} of ${under.id}; wait for the last ${LATE_START_MIN_SECONDS} s`);

  const kept = await readCanvas(b.page);
  let secondsLeft = Infinity;
  while (secondsLeft >= LATE_START_MIN_SECONDS) {
    await sleep(100);
    secondsLeft =
      parseClockSeconds(await b.page.locator(SELECTORS.clock).textContent()) ?? secondsLeft;
  }
  await b.page.locator(`${BUTTON} button`).click();
  await sleep(QUIET_MS);
  const late = await look(table, [word], "quickdraw-2-late");
  const unchanged = same(kept, await readCanvas(b.page));
  const { inChat } = await guess(a, b, [word]);
  return {
    plan: "quickdraw",
    word,
    pressedDuring: { ...under, progress },
    after,
    secondsLeft,
    late,
    unchanged,
    guessedInChat: inChat,
  };
}

async function playSingle(table: Table, word: string): Promise<SingleTurn> {
  const { a, b, worker } = table;
  await drawFirst(table, word);
  const drawn = await readCanvas(b.page);
  await worker.evaluate(installProbe);
  const pressedAt = Date.now();
  await b.page.locator(`${BUTTON} button`).click({ force: true });
  await worker.evaluate(pressCommand, COMMAND);
  await sleep(QUIET_MS);
  const requests = ((await worker.evaluate(readProbe))?.messages ?? []).filter(
    ({ type, at }) => type === "GET_DRAWING" && at >= pressedAt,
  ).length;
  const seen = await look(table, [word], "single-1");
  const unchanged = same(drawn, await readCanvas(b.page));

  const offAt = Date.now();
  await worker.evaluate(writeSettings, { ...B_SETTINGS, enabled: false });
  let buttonGoneMs: number | null = null;
  for (; buttonGoneMs === null && Date.now() < offAt + 3_000; await sleep(20)) {
    if ((await readButton(b.page)) === null) buttonGoneMs = Date.now() - offAt;
  }
  const listening = await worker.evaluate(sendToTab, "DRAW_ANOTHER");
  await sleep(QUIET_MS);
  const off = { buttonGoneMs, listening, unchanged: same(drawn, await readCanvas(b.page)) };
  step(`switched OFF: ${JSON.stringify(off)}`);
  const { inChat } = await guess(a, b, [word]);
  return { plan: "single", word, look: seen, unchanged, requests, off, guessedInChat: inChat };
}

/** B's turn with the switch OFF since before the choice. */
async function playOffTurn({ a, b, worker }: Table): Promise<OffTurn> {
  const from = Date.now();
  const word = (await readOffered(b.page))[0] ?? "";
  step(`switch OFF; B picks "${word}"`);
  await pick(b, word);
  let buttonSeen = false;
  for (const until = Date.now() + 3_000; Date.now() < until; await sleep(100)) {
    buttonSeen ||= (await readButton(b.page)) !== null;
  }
  await worker.evaluate(pressCommand, COMMAND);
  await sleep(QUIET_MS);
  buttonSeen ||= (await readButton(b.page)) !== null;
  const blank = (await readCanvas(b.page)).ink.every((bits) => bits === 0);
  await b.page.screenshot({ path: `${OUT_DIR}off-turn.png` });
  const messages = ((await worker.evaluate(readProbe))?.messages ?? []).filter((m) => m.at >= from);
  const final = await worker.evaluate(readStatus);
  const { inChat } = await guess(a, b, [word]);
  return {
    plan: "off",
    word,
    buttonSeen,
    blank,
    messages: messages.map(({ type }) => type),
    final,
    guessedInChat: inChat,
  };
}

/** Both words of a Combination turn, with other drawings to get; then a click. */
async function playCombination(table: Table): Promise<CombinationTurn> {
  const { a, b, worker } = table;
  const choices = b.page.locator(SELECTORS.wordChoice);
  const more = (word: string) => (table.drawings.get(word)?.length ?? 0) > 1;
  const before = await worker.evaluate(readStatus);
  const words: string[] = [];
  for (const round of [1, 2]) {
    // The second five show once the first word is picked.
    const offered = (await readOffered(b.page)).filter((word) => !words.includes(word));
    const word = offered.find(more);
    if (word === undefined)
      throw new Error(`nothing with another drawing in ${offered.join(", ")}`);
    step(`Combination, word ${round}: ${offered.join(" / ")}; B picks "${word}"`);
    words.push(word);
    await choices
      .filter({ visible: true })
      .filter({ hasText: exactText(word) })
      .first()
      .click();
    if (round === 1) await sleep(600);
  }
  await b.page.evaluate(logClicks, CLICKABLE);
  const statuses = pollStatus(worker, Date.now());
  const { wordText } = await waitForTurn(b, 10_000);
  const parts = wordText.split(COMBINATION_JOINER);
  await statuses.final(30_000, before);
  await statuses.stop();
  await sleep(SETTLE_MS);
  const first = await look(table, parts, "combination-1-first");
  const times = await drawAgain(table, () => b.page.locator(`${BUTTON} button`).click());
  const clicked = { ...(await look(table, parts, "combination-2-clicked")), ...times };
  const { inChat } = await guess(a, b, guessVariants(wordText));
  return { plan: "combination", word: wordText, first, clicked, guessedInChat: inChat };
}

// ---- What the canvases show.

/** Every drawing of each word, as the extension gets them (spec 04 §4: `drawings`, then `others`). */
async function readDrawings(apiBase: string): Promise<Map<string, QDDrawing[]>> {
  const found = new Map<string, QDDrawing[]>();
  for (const word of ALL_WORDS) {
    const url = `${apiBase}/api/v1/drawing?word=${encodeURIComponent(word)}&all=1`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const body = (await response.json()) as AllDrawingsResponse;
    if (!body.matched) throw new Error(`the API has no drawing for "${word}"`);
    const others = body.others?.map(({ drawing }) => drawing) ?? [];
    found.set(word, [...body.drawings, ...others]);
  }
  return found;
}

/** Screenshots, and which drawing each canvas shows; a Combination word's two halves on their own. */
async function look(table: Table, words: readonly string[], shot: string): Promise<Look> {
  const { a, b } = table;
  const [canvasA, canvasB] = await Promise.all([readCanvas(a.page), readCanvas(b.page)]);
  const shown = (canvas: Canvas) =>
    words.map((word, i) => {
      const part = words.length === 1 ? canvas : half(canvas, i);
      return best(part, table.drawings.get(word) ?? [], (m) =>
        Math.min(m.linesWithInk, m.inkOnLines),
      );
    });
  const result: Look = {
    shot: `${shot}-B.png`,
    A: shown(canvasA),
    B: shown(canvasB),
    button: await readButton(b.page),
    clears: (await b.page.evaluate(readClicks)).filter(({ on }) => on === "clear").length,
  };
  await b.page.screenshot({ path: `${OUT_DIR}${result.shot}` });
  await a.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shot}-canvas-A.png` });
  step(`${shot}: ${JSON.stringify({ ...result, shot: undefined })}`);
  return result;
}

/** The drawing that fits the ink best, by `score`. */
function best(
  canvas: Canvas,
  drawings: readonly QDDrawing[],
  score: (match: { linesWithInk: number; inkOnLines: number }) => number,
): Shown {
  const scored = drawings.map((drawing) => ({
    id: drawing.id,
    match: score(compare(canvas, fitStrokes(drawing, canvas.width, canvas.height))),
  }));
  return scored.reduce((x, y) => (y.match > x.match ? y : x), { id: "none", match: 0 });
}

/** How the canvas's ink and a drawing's lines cover each other. */
function compare(canvas: Canvas, strokes: readonly (readonly Point[])[]) {
  const { width, height, ink } = canvas;
  const near = new Uint8Array(width * height);
  let samples = 0;
  let withInk = 0;
  for (const { x, y } of strokes.flatMap(alongStroke)) {
    samples++;
    let hit = false;
    for (let dy = -INK_REACH; dy <= INK_REACH; dy++) {
      for (let dx = -INK_REACH; dx <= INK_REACH; dx++) {
        const distance = Math.hypot(dx, dy);
        const [px, py] = [x + dx, y + dy];
        if (distance > INK_REACH || px < 0 || py < 0 || px >= width || py >= height) continue;
        near[py * width + px] = 1;
        if (distance <= LINE_REACH && ink[py * width + px] !== 0) hit = true;
      }
    }
    if (hit) withInk++;
  }
  let inked = 0;
  let onLines = 0;
  for (let i = 0; i < ink.length; i++) {
    if (ink[i] === 0) continue;
    inked++;
    if (near[i] !== 0) onLines++;
  }
  return {
    linesWithInk: samples === 0 ? 0 : withInk / samples,
    inkOnLines: inked === 0 ? 0 : onLines / inked,
  };
}

/** Whole pixels along the stroke, at most 4 apart. */
function alongStroke(stroke: readonly Point[]): Point[] {
  return stroke.flatMap((to, i) => {
    const from = stroke[i - 1] ?? to;
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4));
    return Array.from({ length: steps }, (_, k) => ({
      x: Math.round(from.x + ((to.x - from.x) * (k + 1)) / steps),
      y: Math.round(from.y + ((to.y - from.y) * (k + 1)) / steps),
    }));
  });
}

/** The canvas's left (0) or right (1) half, where a Combination word's part is drawn. */
function half({ width, height, ink }: Canvas, side: number): Canvas {
  const w = Math.floor(width / 2);
  const part = new Uint8Array(w * height);
  for (let y = 0; y < height; y++) {
    part.set(ink.subarray(y * width + side * w, y * width + side * w + w), y * w);
  }
  return { width: w, height, ink: part };
}

function same(a: Canvas, b: Canvas): boolean {
  return a.ink.length === b.ink.length && a.ink.every((value, i) => value === b.ink[i]);
}

async function readCanvas(page: Page): Promise<Canvas> {
  const { width, height, ink } = await page.evaluate(copyInk, SELECTORS.canvas);
  return { width, height, ink: new Uint8Array(Buffer.from(ink, "base64")) };
}

// ---- The page and the popup.

function readButton(page: Page): Promise<ButtonState | null> {
  return page.evaluate(findButton, {
    host: BUTTON,
    bar: SELECTORS.gameBar,
    chat: LOBBY_SELECTORS.chatInput,
  });
}

async function readOffered(page: Page): Promise<string[]> {
  const words = page.locator(SELECTORS.wordChoice).filter({ visible: true });
  return (await words.allTextContents()).map((text) => text.trim());
}

/** The popup's shortcut for "Draw another", and the one the browser has for it. */
async function readPopup(
  context: Awaited<ReturnType<typeof openBrowsers>>["contextB"],
  id: string,
) {
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent !== "…");
    await sleep(300);
    await page.screenshot({ path: `${OUT_DIR}popup.png`, fullPage: true });
    const shortcut = (await page.locator("#shortcut-another").textContent()) ?? "";
    return { shortcut, registered: await page.evaluate(readCommandShortcut, COMMAND) };
  } finally {
    await page.close();
  }
}

// ---- Page and worker functions: run in the browser, so self-contained (see live-lib.ts). ----

type Tab = { id?: number };
declare const chrome: {
  tabs: {
    query(info: { url: string }): Promise<Tab[]>;
    sendMessage(id: number, message: unknown): Promise<unknown>;
  };
  commands: {
    getAll(): Promise<{ name?: string; shortcut?: string }[]>;
    /** `dispatch` runs the listeners as a key press would; not in Chrome's documentation. */
    onCommand: { dispatch(command: string, tab: Tab | undefined): void };
  };
};

async function readCommandShortcut(name: string): Promise<string> {
  const commands = await chrome.commands.getAll();
  return commands.find((command) => command.name === name)?.shortcut ?? "";
}

async function pressCommand(command: string): Promise<void> {
  const [tab] = await chrome.tabs.query({ url: "https://skribbl.io/*" });
  chrome.commands.onCommand.dispatch(command, tab);
}

/** Whether the skribbl.io tab has a listener for the message. */
async function sendToTab(type: string): Promise<boolean> {
  const [tab] = await chrome.tabs.query({ url: "https://skribbl.io/*" });
  if (tab?.id === undefined) throw new Error("no skribbl.io tab");
  return chrome.tabs.sendMessage(tab.id, { type }).then(
    () => true,
    () => false,
  );
}

/** Records every click on our button and the game's Clear from now on; again, it starts from none. */
function logClicks(args: { button: string; actions: string; clear: number }): void {
  const scope = window as unknown as { autosketchClicks?: Click[] };
  if (scope.autosketchClicks) {
    scope.autosketchClicks.length = 0;
    return;
  }
  const clicks: Click[] = [];
  scope.autosketchClicks = clicks;
  document.addEventListener(
    "click",
    (event) => {
      const at = Date.now();
      const path = event.composedPath();
      const button = document.querySelector(args.button);
      const clear = document.querySelectorAll(args.actions)[args.clear];
      if (button && path.includes(button)) clicks.push({ on: "button", at });
      if (clear && path.includes(clear)) clicks.push({ on: "clear", at });
    },
    true,
  );
}

function readClicks(): Click[] {
  return (window as unknown as { autosketchClicks: Click[] }).autosketchClicks;
}

/** Every pixel darker than white, as base64 bytes (0 or 1), from a copy: the game's canvas isn't read. */
function copyInk(selector: string): { width: number; height: number; ink: string } {
  const canvas = document.querySelector<HTMLCanvasElement>(selector);
  if (!canvas) throw new Error("no canvas");
  const { width, height } = canvas;
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no 2D context");
  context.drawImage(canvas, 0, 0);
  const data = context.getImageData(0, 0, width, height).data;
  let bytes = "";
  for (let i = 0; i < width * height; i++) {
    const dark = Math.min(data[i * 4] ?? 255, data[i * 4 + 1] ?? 255, data[i * 4 + 2] ?? 255);
    bytes += String.fromCharCode(dark < 128 ? 1 : 0);
  }
  return { width, height, ink: btoa(bytes) };
}

/** The button as the user sees it, or null if it isn't in the page. */
function findButton(args: { host: string; bar: string; chat: string }): ButtonState | null {
  const host = document.querySelector(args.host);
  const button = host?.shadowRoot?.querySelector("button");
  if (!host || !button) return null;
  const bar = document.querySelector(args.bar);
  const own = button.getBoundingClientRect();
  const range = document.createRange();
  const overlaps: string[] = [];
  for (const element of bar?.querySelectorAll("*") ?? []) {
    if (element === host || element.childElementCount > 0) continue;
    if (getComputedStyle(element).visibility === "hidden") continue;
    // Text can be narrower than its element.
    range.selectNodeContents(element);
    const box = element.textContent?.trim() ? range : element;
    for (const rect of box.getClientRects()) {
      const apart =
        rect.right <= own.left ||
        rect.left >= own.right ||
        rect.bottom <= own.top ||
        rect.top >= own.bottom;
      if (!apart) overlaps.push(`${element.tagName}.${element.className}`);
    }
  }
  const barBox = bar?.getBoundingClientRect();
  return {
    text: button.textContent?.trim() ?? "",
    disabled: button.getAttribute("aria-disabled") === "true",
    inBar:
      barBox !== undefined &&
      own.width > 0 &&
      own.top >= barBox.top &&
      own.bottom <= barBox.bottom &&
      own.left >= barBox.left &&
      own.right <= barBox.right,
    overlaps,
    chatHasFocus: document.activeElement === document.querySelector(args.chat),
  };
}

// Exit explicitly: nothing the script started may keep it running once main() is over.
process.exit(
  await main().catch((error: unknown) => {
    console.error(error);
    return 1;
  }),
);
