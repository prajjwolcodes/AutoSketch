// Live check for M11 (T11.8 in docs/TASKS.md; docs/specs/11-scene-recipes.md §12): rich drawings on the
// real skribbl.io. Two games side by side, each in a private room of its own: player A, who guesses, in a
// plain browser, and player B with the built extension and its default settings, but for the switch. The
// second room is made once the first game runs: skribbl.io gives no second one in the same second.
//
// What a canvas shows is compared pixel by pixel: A's with B's, and B's with what our composer says for
// the word (each of its recipes and drawings is composed; one of them must be exactly what is there).
//
// Game 1, Normal mode, custom words only. B's turns:
// - three common words: at Fast; at Natural, and then a line by B's own mouse, which must be a black brush
//   stroke; and at Fast with a click on "Draw another", which must clear once and draw the next picture;
// - an abstract word, whose scene has no drawing of the word itself;
// - a common word at Natural again, where B's mouse draws in the middle of the scene: AutoSketch stops at
//   once, and the line is black and thin, with no fill.
// A guesses B's word each time.
// Game 2, Combination mode: each of the two words in its half, with its fills.
//
// Not part of `pnpm test`: it needs the network and opens four browser windows for about 3 minutes. Run it
// against a local API built from this checkout:
//   1. pnpm --filter api build, then `next start --port 3001` in apps/api;
//   2. WXT_API_BASE=http://localhost:3001 pnpm --filter extension e2e:m11 (builds the extension).
// Output goes to e2e/out/m11/ (gitignored): the guesser's canvas after each drawing, and results.json. Exit
// code 1 if any verdict is false.
import type {
  AllDrawingsResponse,
  LibraryDrawing,
  Recipe,
  SceneRequest,
  Settings,
  Status,
  WordScenes,
} from "@autosketch/shared";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import type { Page, Worker } from "playwright";
import { COMBINATION_JOINER, SELECTORS, WORD_MODES } from "../src/skribbl/selectors.ts";
import {
  CHANNEL,
  exactText,
  guess,
  guessVariants,
  openBrowsers,
  openPlayer,
  playOthersTurn,
  pressInPage,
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

// The shared package imports without file extensions, which Node can't resolve by itself.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".")) throw error;
      return next(`${specifier}.ts`, context);
    }
  },
});
const { composeScene, DEFAULT_SETTINGS, PART_BRUSH, recipeFor, resolveBrush } = (await import(
  new URL("../../../packages/shared/src/index.ts", import.meta.url).href
)) as typeof import("@autosketch/shared");

/** Emptied at the start of each run, so no shot from an earlier run is left in it. */
const OUT_DIR = fileURLToPath(new URL("./out/m11/", import.meta.url));

const COMMON = ["cat", "house", "sun", "fish", "tree", "car"] as const;
/** Scenes without a drawing of the word itself (spec 11 §8a). */
const ABSTRACT = ["night", "sunrise", "beach", "rain"] as const;
/** 10 entries, the game's minimum (spec 02 §9). */
const WORDS = [...COMMON, ...ABSTRACT];
const PAIRS = ["cat", "house", "sun", "fish", "tree", "car", "boat", "apple", "flower", "pizza"];
/** One turn per plan, and two of slack. */
const ROUNDS = 7;
const B_SETTINGS: Settings = { ...DEFAULT_SETTINGS, enabled: true };
const NATURAL: Settings = { ...B_SETTINGS, speed: "natural" };
const BUTTON = "#autosketch-draw-another";
/** The size of the brush that B's own line has, and room for its rounding. */
const LINE_REACH = 6;

type Plan = "fast" | "natural" | "another" | "abstract" | "interrupted";
const PLANS: readonly Plan[] = ["fast", "another", "natural", "abstract", "interrupted"];

type Pixels = { width: number; height: number; rgb: Buffer };
type Look = {
  shot: string;
  /** Pixels that differ between the guesser's canvas and the drawer's. */
  guesserDiffers: number;
  /** The recipes and drawings that give exactly this canvas. */
  is: string[];
  colours: number;
};
type OwnLine = {
  /** Pixels that changed, those of them that aren't black, and those away from the line. */
  changed: number;
  notBlack: number;
  elsewhere: number;
  guesserDiffers: number;
};
type Turn = {
  plan: Plan | "combination";
  word: string;
  status: Status | null;
  /** From the click on the word to the end of the drawing. */
  seconds: number;
  looks: Look[];
  clears?: number;
  ownLine?: OwnLine;
  guessedInChat: boolean;
};
type Table = {
  a: Player;
  b: Player;
  worker: Worker;
  scenes: ReadonlyMap<string, WordAnswer>;
};
type WordAnswer = { drawings: LibraryDrawing[]; scenes: WordScenes };

async function main(): Promise<number> {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const apiBase = await readApiBase();
  const health = (await (await fetch(`${apiBase}/api/health`)).json()) as Record<string, unknown>;
  step(`API ${apiBase}: ${JSON.stringify(health)}`);
  const scenes = new Map<string, WordAnswer>();
  for (const word of new Set([...WORDS, ...PAIRS]))
    scenes.set(word, await readScenes(apiBase, word));

  const errors: ConsoleError[] = [];
  let running = () => {};
  const firstRuns = new Promise<void>((resolve) => (running = resolve));
  const [normal, combination] = await Promise.all([
    playGame("normal", errors, scenes, playNormal, running),
    firstRuns.then(() => playGame("combination", errors, scenes, playCombination)),
  ]);

  const turns = [...normal.turns, ...combination.turns];
  const looks = turns.flatMap((turn) => turn.looks);
  const turnOf = (plan: Turn["plan"]) => turns.find((turn) => turn.plan === plan);
  const extensionErrors = errors.filter(
    ({ source, text }) => source.startsWith("chrome-extension://") || /autosketch/i.test(text),
  );
  const isOwnLine = (line: OwnLine | undefined) =>
    line !== undefined &&
    line.changed > 100 &&
    line.notBlack === 0 &&
    line.elsewhere === 0 &&
    line.guesserDiffers === 0;
  const another = turnOf("another");
  const verdict = {
    everyPlanPlayed:
      PLANS.every((plan) => turnOf(plan) !== undefined) && combination.turns.length === 1,
    drawingsDone: turns.every(({ plan, status }) =>
      plan === "interrupted" ? status?.kind === "aborted" : status?.kind === "done",
    ),
    guesserSeesTheSame: looks.every(({ guesserDiffers }) => guesserDiffers === 0),
    asComposed: looks.every(({ is }) => is.length > 0),
    inColours: looks.every(({ colours }) => colours >= 3),
    anotherIsTheNextPicture:
      another?.clears === 1 &&
      another.looks.length === 2 &&
      !another.looks[1]!.is.some((name) => another.looks[0]!.is.includes(name)),
    ownLineAfterIsBlack: isOwnLine(turnOf("natural")?.ownLine),
    ownLineStopsTheScene:
      isOwnLine(turnOf("interrupted")?.ownLine) &&
      JSON.stringify(turnOf("interrupted")?.status) ===
        JSON.stringify({ kind: "aborted", reason: "user-drew" }),
    asksWhichDataFirst: [normal, combination].every(({ fetches }) =>
      fetches[0]?.endsWith("/api/health"),
    ),
    // "icon/16.png" and the like are its own files, which setIcon loads for the switch's icon.
    onlyOurApi: [normal, combination].every(({ fetches }) =>
      fetches.every((url) => url.startsWith(`${apiBase}/`) || /^icon(-off)?\/\d+\.png$/.test(url)),
    ),
    guessesTaken: turns.every(({ guessedInChat }) => guessedInChat),
    noExtensionErrors: extensionErrors.length === 0,
  };
  const results = {
    date: new Date().toISOString(),
    browser: `${CHANNEL} ${normal.version}`,
    apiBase,
    health,
    settings: B_SETTINGS,
    turns,
    fetches: { normal: normal.fetches, combination: combination.fetches },
    consoleErrors: errors,
    verdict,
  };
  await writeFile(`${OUT_DIR}results.json`, `${JSON.stringify(results, null, 2)}\n`);
  console.log("\n=== Verdict");
  for (const [name, ok] of Object.entries(verdict)) console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  console.log(`console errors: ${errors.length} (from the extension: ${extensionErrors.length})`);
  console.log(`output: ${OUT_DIR}`);
  return Object.values(verdict).every(Boolean) ? 0 : 1;
}

/** One game with its own two browsers. */
async function playGame(
  name: "normal" | "combination",
  errors: ConsoleError[],
  scenes: Table["scenes"],
  play: (table: Table) => Promise<Turn[]>,
  onRunning?: () => void,
): Promise<{ turns: Turn[]; fetches: string[]; version: string }> {
  const phase = () => name;
  const browsers = await openBrowsers(B_SETTINGS, errors, phase);
  const { contextA, contextB, extensionId, worker } = browsers;
  try {
    if (name === "normal") await shootPopup(browsers.contextB, extensionId);
    const a = await openPlayer(contextA, "A", errors, phase);
    const b = await openPlayer(contextB, "B", errors, phase);
    await setUpRoom(a, b, name === "normal" ? WORDS : PAIRS, {
      mode: name === "normal" ? WORD_MODES.normal : WORD_MODES.combination,
      rounds: String(name === "normal" ? ROUNDS : 2),
      drawTime: "80",
    });
    onRunning?.();
    const turns = await play({ a, b, worker, scenes });
    // A restarted worker has none: then this fails, and says so.
    const fetches = (await worker.evaluate(readProbe))?.fetches.map(({ url }) => url) ?? [];
    return { turns, fetches, version: contextB.browser()!.version() };
  } finally {
    await browsers.close();
  }
}

// ---- Turns.

async function playNormal(table: Table): Promise<Turn[]> {
  const { a, b, worker } = table;
  const turns: Turn[] = [];
  const seen = new Set<string>();
  for (let turn = 0; turns.length < PLANS.length;) {
    const drawer = await waitForWordChoice([a, b], 120_000);
    if (drawer.name === "A") {
      await playOthersTurn(a, b, false);
      continue;
    }
    if (++turn > ROUNDS) throw new Error("the game ran out of B's turns");
    const offered = await readOffered(b.page);
    const fits = (plan: Plan) =>
      offered.find(
        (word) =>
          !seen.has(word) &&
          (plan === "abstract" ? ABSTRACT : COMMON).some((candidate) => candidate === word),
      );
    const plan = PLANS.find((p) => !turns.some((done) => done.plan === p) && fits(p) !== undefined);
    const word = (plan && fits(plan)) ?? offered[0] ?? "";
    step(`B is offered ${offered.join(" / ")}; picks "${word}" (${plan ?? "nothing wanted"})`);
    if (plan === undefined) {
      await pick(b, word);
      await guess(a, b, [word]);
      continue;
    }
    seen.add(word);
    const slow = plan === "natural" || plan === "interrupted";
    await worker.evaluate(writeSettings, slow ? NATURAL : B_SETTINGS);
    turns.push(await playTurn(table, plan, word));
  }
  return turns;
}

async function playTurn(table: Table, plan: Plan, word: string): Promise<Turn> {
  const { a, b, worker } = table;
  const before = await worker.evaluate(readStatus);
  const statuses = pollStatus(worker, Date.now());
  const pickedAt = Date.now();
  await pick(b, word);
  const shot = `normal-${plan}-${word}`;
  const looks: Look[] = [];
  let ownLine: OwnLine | undefined;
  let clears: number | undefined;
  if (plan === "interrupted") {
    for (const deadline = Date.now() + 40_000; ; await sleep(30)) {
      if (Date.now() > deadline) throw new Error(`"${word}" didn't get to its middle`);
      const status = await worker.evaluate(readStatus);
      if (status?.kind === "drawing" && status.progress > 0.35) break;
    }
    ownLine = await drawOwnLine(table, true);
    await a.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shot}.png` });
  }
  const status = await statuses.final(60_000, before);
  const seconds = (Date.now() - pickedAt) / 1000;
  await statuses.stop();
  if (plan !== "interrupted") {
    await sleep(SETTLE_MS);
    looks.push(await look(table, [word], shot));
  }
  if (plan === "another") {
    await b.page.evaluate(countClears, SELECTORS.actions);
    const again = pollStatus(worker, Date.now());
    await b.page.locator(`${BUTTON} button`).click();
    const next = await again.final(60_000, status);
    await again.stop();
    if (next?.kind !== "done") throw new Error(`Draw another ended with ${JSON.stringify(next)}`);
    await sleep(SETTLE_MS);
    looks.push(await look(table, [word], `${shot}-again`));
    clears = await b.page.evaluate(readClears);
  }
  if (plan === "natural") ownLine = await drawOwnLine(table, false);
  const { inChat } = await guess(a, b, [word]);
  return {
    plan,
    word,
    status,
    seconds,
    looks,
    ...(clears === undefined ? {} : { clears }),
    ...(ownLine === undefined ? {} : { ownLine }),
    guessedInChat: inChat,
  };
}

async function playCombination(table: Table): Promise<Turn[]> {
  const { a, b, worker } = table;
  while ((await waitForWordChoice([a, b], 120_000)).name === "A") await playOthersTurn(a, b, true);
  const before = await worker.evaluate(readStatus);
  const statuses = pollStatus(worker, Date.now());
  for (const round of [1, 2]) {
    const offered = await readOffered(b.page);
    step(`Combination, word ${round}: ${offered.join(" / ")}; B picks "${offered[0]}"`);
    await pressInPage(b.page.locator(SELECTORS.wordChoice).filter({ visible: true }).first());
    if (round === 1) await sleep(600);
  }
  const pickedAt = Date.now();
  const { wordText } = await waitForTurn(b, 10_000);
  const status = await statuses.final(60_000, before);
  const seconds = (Date.now() - pickedAt) / 1000;
  await statuses.stop();
  await sleep(SETTLE_MS);
  const words = wordText.split(COMBINATION_JOINER);
  const looks = [await look(table, words, `combination-${words.join("-")}`)];
  const { inChat } = await guess(a, b, guessVariants(wordText));
  return [{ plan: "combination", word: wordText, status, seconds, looks, guessedInChat: inChat }];
}

async function pick({ page }: Player, word: string): Promise<void> {
  const choice = page
    .locator(SELECTORS.wordChoice)
    .filter({ visible: true })
    .filter({ hasText: exactText(word) });
  await pressInPage(choice.first());
  await waitForTurn({ name: "B", page }, 10_000);
}

async function readOffered(page: Page): Promise<string[]> {
  const texts = await page
    .locator(SELECTORS.wordChoice)
    .filter({ visible: true })
    .allTextContents();
  return texts.map((text) => text.trim());
}

/**
 * A short line by B's real mouse, near the canvas's upper left corner. `during`: while AutoSketch draws, so
 * the canvas before it is read in the page itself, at the moment of the press. A press that doesn't reach
 * the canvas, because an advert is over it or has just moved it, is tried again; one that does is not.
 */
async function drawOwnLine({ a, b }: Table, during: boolean): Promise<OwnLine> {
  const canvas = b.page.locator(SELECTORS.canvas);
  const { width, height } = await readCanvas(b.page);
  const [from, to] = [
    { x: 40, y: 30 },
    { x: 140, y: 30 },
  ];
  for (let tries = 1; ; tries++) {
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    if (box === null) throw new Error("no canvas");
    const client = ({ x, y }: { x: number; y: number }) =>
      [box.x + ((x + 0.5) / width) * box.width, box.y + ((y + 0.5) / height) * box.height] as const;
    await b.page.mouse.move(...client(from));
    await b.page.evaluate(copyAtPress, SELECTORS.canvas);
    await b.page.mouse.down();
    await b.page.mouse.move(...client(to), { steps: 5 });
    await b.page.mouse.up();
    const hit = await b.page.evaluate(readHit);
    if (hit === "the canvas") break;
    step(`B's press hit ${hit}, with the canvas at ${JSON.stringify(box)}`);
    if (tries === 5) throw new Error("B's mouse doesn't reach the canvas");
    await sleep(500);
  }
  await sleep(during ? 3_000 : SETTLE_MS); // long enough for AutoSketch to go on, if it did
  const before = Buffer.from(await b.page.evaluate(readCopy), "base64");
  const { rgb } = await readCanvas(b.page);
  const line = { changed: 0, notBlack: 0, elsewhere: 0 };
  for (let i = 0; i < width * height; i++) {
    const at = i * 3;
    if (rgb.compare(before, at, at + 3, at, at + 3) === 0) continue;
    line.changed += 1;
    if (rgb[at] !== 0 || rgb[at + 1] !== 0 || rgb[at + 2] !== 0) line.notBlack += 1;
    const [x, y] = [i % width, Math.floor(i / width)];
    const inside =
      x >= from.x - LINE_REACH && x <= to.x + LINE_REACH && Math.abs(y - from.y) <= LINE_REACH;
    if (!inside) line.elsewhere += 1;
  }
  const guesser = await readCanvas(a.page);
  const ownLine = { ...line, guesserDiffers: differing(rgb, guesser.rgb) };
  step(`B's own line${during ? " in the middle of a scene" : ""}: ${JSON.stringify(ownLine)}`);
  return ownLine;
}

// ---- What the canvases show.

async function look({ a, b, scenes }: Table, words: string[], shot: string): Promise<Look> {
  const [guesser, drawer] = [await readCanvas(a.page), await readCanvas(b.page)];
  await a.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shot}.png` });
  const is = whichScene(drawer, words, scenes);
  const colours = new Set<number>();
  for (let i = 0; i < guesser.rgb.length; i += 3) colours.add(guesser.rgb.readUIntBE(i, 3));
  const seen = {
    shot: `${shot}.png`,
    guesserDiffers: differing(guesser.rgb, drawer.rgb),
    is,
    colours: colours.size,
  };
  step(`${words.join("+")}: ${JSON.stringify(seen)}`);
  return seen;
}

/** The scenes that give exactly this canvas: a word's, or a Combination word's in its two halves. */
function whichScene(canvas: Pixels, words: string[], scenes: Table["scenes"]): string[] {
  const { width, height } = canvas;
  const brush = resolveBrush("auto", width);
  if (words.length === 1) {
    const room: SceneRequest = { width, height, brush };
    return scenesLike(canvas, 0, room, words[0]!, scenes);
  }
  const left = Math.floor(width / 2);
  const halves = [
    scenesLike(canvas, 0, { width: left, height, brush, alone: true }, words[0]!, scenes),
    scenesLike(
      canvas,
      left,
      { width: width - left, height, brush, alone: true },
      words[1]!,
      scenes,
    ),
  ] as const;
  return halves[0].flatMap((first) => halves[1].map((second) => `${first} + ${second}`));
}

function scenesLike(
  canvas: Pixels,
  left: number,
  { width, height, brush, alone }: SceneRequest,
  word: string,
  scenes: Table["scenes"],
): string[] {
  const { drawings, scenes: own } = scenes.get(word)!;
  const pictures: { name: string; recipe: Recipe; drawing: LibraryDrawing | null }[] = [];
  for (const [kind, recipes] of [
    ["by hand", own.byHand],
    ["by rule", own.byRule],
  ] as const) {
    for (const drawing of drawings) {
      const recipe = recipeFor(drawing.id, recipes);
      if (recipe !== null) pictures.push({ name: `${kind}, ${drawing.id}`, recipe, drawing });
    }
  }
  for (const recipe of own.byHand) {
    if (recipe.subject === undefined) {
      pictures.push({ name: `by hand, ${recipe.word}`, recipe, drawing: null });
    }
  }
  return pictures.flatMap(({ name, recipe, drawing }) => {
    const composed = composeScene(recipe, {
      width,
      height,
      brush,
      partBrush: PART_BRUSH,
      library: (part) => [
        ...(own.parts.drawings[part] ?? []),
        ...(drawing !== null && part === recipe.subject ? [drawing] : []),
      ],
      parts: own.parts.looks,
      alone: alone === true,
    }).canvas;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const [ours, theirs] = [(y * width + x) * 4, (y * canvas.width + left + x) * 3];
        for (let c = 0; c < 3; c++) {
          if (composed.data[ours + c] !== canvas.rgb[theirs + c]) return [];
        }
      }
    }
    return [name];
  });
}

async function readScenes(apiBase: string, word: string): Promise<WordAnswer> {
  const url = `${apiBase}/api/v1/drawing?word=${encodeURIComponent(word)}&all=1&scene=1`;
  const reply = (await (await fetch(url)).json()) as AllDrawingsResponse;
  if (!reply.matched || reply.scenes === undefined)
    throw new Error(`the API has no scene for ${word}`);
  const drawings = [...reply.drawings, ...(reply.others ?? []).map(({ drawing }) => drawing)];
  return { drawings, scenes: reply.scenes };
}

async function readCanvas(page: Page): Promise<Pixels> {
  const { width, height, rgb } = await page.evaluate(readRgb, SELECTORS.canvas);
  return { width, height, rgb: Buffer.from(rgb, "base64") };
}

function differing(one: Buffer, other: Buffer): number {
  if (one.length !== other.length) return Infinity;
  let count = 0;
  for (let i = 0; i < one.length; i += 3) {
    if (one[i] !== other[i] || one[i + 1] !== other[i + 1] || one[i + 2] !== other[i + 2])
      count += 1;
  }
  return count;
}

/** The popup with its new row, as a user sees it with the default settings. */
async function shootPopup(
  context: Awaited<ReturnType<typeof openBrowsers>>["contextB"],
  extensionId: string,
): Promise<void> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const style = await page.locator('input[name="drawing-style"]:checked').inputValue();
  await page.locator("body").screenshot({ path: `${OUT_DIR}popup.png` });
  await page.close();
  step(`popup: drawing style ${style}`);
  if (style !== "rich") throw new Error("the drawing style isn't Rich by default");
}

// ---- Page functions: run in the browser, so self-contained (see live-lib.ts). ----

/** The canvas's red, green and blue, in base64. */
function readRgb(selector: string): { width: number; height: number; rgb: string } {
  const canvas = document.querySelector<HTMLCanvasElement>(selector);
  const context = canvas?.getContext("2d");
  if (!canvas || !context) throw new Error("no canvas or 2D context");
  const { width, height } = canvas;
  const { data } = context.getImageData(0, 0, width, height);
  const parts: string[] = [];
  for (let i = 0; i < data.length; i += 4) {
    parts.push(String.fromCharCode(data[i]!, data[i + 1]!, data[i + 2]!));
  }
  return { width, height, rgb: btoa(parts.join("")) };
}

type Copying = {
  __autosketchCopy?: string;
  __autosketchHit?: string;
  __autosketchClears?: number;
};

/** Keeps the canvas as it is when the user's next press reaches the page, before anything reacts to it. */
function copyAtPress(selector: string): void {
  delete (globalThis as Copying).__autosketchHit;
  addEventListener(
    "pointerdown",
    ({ target }) => {
      const canvas = document.querySelector<HTMLCanvasElement>(selector)!;
      const { outerHTML = "" } = target as Partial<Element>;
      (globalThis as Copying).__autosketchHit =
        target === canvas ? "the canvas" : outerHTML.slice(0, 120);
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      const parts: string[] = [];
      for (let i = 0; i < data.length; i += 4) {
        parts.push(String.fromCharCode(data[i]!, data[i + 1]!, data[i + 2]!));
      }
      (globalThis as Copying).__autosketchCopy = btoa(parts.join(""));
    },
    { capture: true, once: true },
  );
}

/** What the press hit; an advert's frame keeps it to itself. */
function readHit(): string {
  return (globalThis as Copying).__autosketchHit ?? "nothing of the page";
}

function readCopy(): string {
  return (globalThis as Copying).__autosketchCopy ?? "";
}

/** Counts clicks on the game's Clear, the second action, from now on. */
function countClears(selector: string): void {
  (globalThis as Copying).__autosketchClears = 0;
  document.querySelectorAll(selector)[1]?.addEventListener("click", () => {
    (globalThis as Copying).__autosketchClears! += 1;
  });
}

function readClears(): number {
  return (globalThis as Copying).__autosketchClears ?? -1;
}

process.exit(
  await main().catch((error: unknown) => {
    console.error(error);
    return 1;
  }),
);
