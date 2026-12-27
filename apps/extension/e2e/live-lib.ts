// What the live checks share (live-v11.ts, live-v12.ts): two players on the real skribbl.io in a
// private room, A in a plain browser and B with the built extension, and what the scripts read from
// their pages and from the extension's service worker.
//
// They run on Node's built-in type stripping. Playwright sends the page and worker functions at the
// bottom to the browser as text, so each must be self-contained: no imports, no calls to other
// functions in this file.
import type { ResolveResponse, Settings, Status } from "@autosketch/shared";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Locator, type Page, type Worker } from "playwright";
import {
  COMBINATION_JOINER,
  LOBBY_SELECTORS,
  SELECTORS,
  TOOLBAR_HIDDEN_CLASS,
} from "../src/skribbl/selectors.ts";

export const SITE = "https://skribbl.io/";
export const EXTENSION_DIR = fileURLToPath(new URL("../.output/chrome-mv3/", import.meta.url));
export const CHANNEL = process.env.E2E_CHANNEL ?? "chrome";
export const VIEWPORT = { width: 1200, height: 800 };
/** E2E_PLAYER_NAME: another name than ours for the two, for pictures (store-shots.ts). */
const PLAYER_NAME = process.env.E2E_PLAYER_NAME || "AutoSketch";
export const NAMES = { A: `${PLAYER_NAME} A`, B: `${PLAYER_NAME} B` } as const;
/** Wait after the final status before reading the canvases: A's copy is sent over the network. */
export const SETTLE_MS = 1_500;
export const FINAL_STATUSES: readonly Status["kind"][] = [
  "done",
  "no-match",
  "no-time",
  "late-start",
  "aborted",
  "error",
];

export type Kind = "icons" | "quickdraw" | "none";
export type PlayerName = keyof typeof NAMES;
export type Player = { name: PlayerName; page: Page };
export type ConsoleError = { player: string; phase: string; text: string; source: string };
export type Probe = {
  installedAt: number;
  /** `status`: the kind of status that a STATUS message brought. */
  messages: { type: string; status?: string; at: number }[];
  fetches: { url: string; at: number }[];
};
export type Ink = { nonWhite: number; black: number; left: number; right: number };

export const startedAt = Date.now();
export const step = (text: string) =>
  console.log(`[${((Date.now() - startedAt) / 1000).toFixed(1)}s] ${text}`);
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- Setup.

export type Browsers = {
  contextA: BrowserContext;
  contextB: BrowserContext;
  extensionId: string;
  /** The extension's service worker, with `installProbe` run in it. */
  worker: Worker;
  close(): Promise<void>;
};

/** Player A's plain browser, and player B's with the built extension and these settings. */
export async function openBrowsers(
  settings: Settings,
  errors: ConsoleError[],
  phase: () => string,
): Promise<Browsers> {
  await access(join(EXTENSION_DIR, "manifest.json")).catch(() => {
    throw new Error(`no build in ${EXTENSION_DIR}: run pnpm --filter extension build`);
  });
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
  // Says when a window went away on its own: the script fails with whatever it did at that moment.
  let closing = false;
  const report = (name: PlayerName) => () => {
    if (!closing) step(`${name}'s browser was closed`);
  };
  browserA.on("disconnected", report("A"));
  contextB.on("close", report("B"));
  const close = async (): Promise<void> => {
    closing = true;
    await contextB.close();
    await browserA.close();
    await rm(profileB, { recursive: true, force: true }).catch(() => {});
  };
  try {
    const cdp = await contextB.browser()!.newBrowserCDPSession();
    const { id: extensionId } = (await cdp.send("Extensions.loadUnpacked", {
      path: EXTENSION_DIR,
    })) as { id: string };
    const worker = await serviceWorker(contextB, extensionId);
    worker.on("console", (message) => {
      if (message.type() !== "error") return;
      errors.push({
        player: "B service worker",
        phase: phase(),
        text: message.text(),
        source: message.location().url,
      });
    });
    await closeWelcomeTab(contextB, extensionId);
    await worker.evaluate(writeSettings, settings);
    await worker.evaluate(installProbe);
    step(`B loaded the extension ${extensionId}; switch ON, speed ${settings.speed}`);
    const contextA = await browserA.newContext({ viewport: VIEWPORT });
    return { contextA, contextB, extensionId, worker, close };
  } catch (error) {
    await close();
    throw error;
  }
}

/** A draws: A picks (two words in Combination mode), B guesses in the chat. */
export async function playOthersTurn(a: Player, b: Player, combination: boolean): Promise<void> {
  const visible = () => a.page.locator(LOBBY_SELECTORS.wordChoice).filter({ visible: true });
  await pressInPage(visible().first());
  if (combination) {
    await sleep(600);
    await pressInPage(visible().first());
  }
  const state = await waitForTurn(a, 10_000);
  step(`A draws "${state.wordText}"; B guesses it`);
  const words = state.wordText.includes(COMBINATION_JOINER)
    ? guessVariants(state.wordText)
    : [state.wordText];
  await guess(b, a, words);
}

/** The forms a Combination word's guess might take; the first is the drawer's word as shown. */
export function guessVariants(word: string): string[] {
  const [first = "", second = ""] = word.split(COMBINATION_JOINER);
  return [word, `${first} ${second}`, `${first}${second}`];
}

/**
 * The guesser types each form until the drawer's turn ends; then, if none was taken, waits for the
 * clock. `inChat`: the guesser's chat says the guesser guessed the word.
 */
export async function guess(
  guesser: Player,
  drawer: Player,
  words: readonly string[],
): Promise<{ word: string | null; inChat: boolean }> {
  let taken: string | null = null;
  for (const word of words) {
    await guesser.page.fill(LOBBY_SELECTORS.chatInput, word);
    await guesser.page.press(LOBBY_SELECTORS.chatInput, "Enter");
    if (await waitForTurnEnd(drawer, 4_000)) {
      taken = word;
      break;
    }
  }
  if (taken === null && !(await waitForTurnEnd(drawer, 100_000))) {
    throw new Error(`${drawer.name}'s turn didn't end`);
  }
  const chat = await guesser.page.evaluate(readText, LOBBY_SELECTORS.chat);
  const inChat = chat.includes(`${NAMES[guesser.name]} guessed the word`);
  step(
    `${guesser.name} guessed ${JSON.stringify(taken)}; in the chat: ${inChat} ` +
      `(chat ends ${JSON.stringify(chat.slice(-120))})`,
  );
  await waitForChoiceGone(drawer);
  return { word: taken, inChat };
}

/** A makes a private room with only these `words`, 5 offered at a time; B joins; A starts the game. */
export async function setUpRoom(
  a: Player,
  b: Player,
  words: readonly string[],
  settings: { mode: string; rounds: string; drawTime: string | null },
): Promise<void> {
  step(`A creates a private room: ${JSON.stringify(settings)}, custom words only`);
  await a.page.goto(SITE);
  await a.page.fill(LOBBY_SELECTORS.nameInput, NAMES.A);
  await pressInPage(a.page.locator(LOBBY_SELECTORS.createRoom));
  await a.page.locator(SELECTORS.gameRoot).waitFor({ state: "visible", timeout: 60_000 });
  await a.page.waitForFunction(
    (selector) => document.querySelector<HTMLInputElement>(selector)?.value.startsWith("https://"),
    LOBBY_SELECTORS.inviteLink,
  );
  const inviteUrl = await a.page.inputValue(LOBBY_SELECTORS.inviteLink);
  await a.page.selectOption(LOBBY_SELECTORS.rounds, settings.rounds);
  if (settings.drawTime) await a.page.selectOption(LOBBY_SELECTORS.drawTime, settings.drawTime);
  await a.page.selectOption(LOBBY_SELECTORS.wordMode, settings.mode);
  await a.page.selectOption(LOBBY_SELECTORS.wordCount, "5");
  await a.page.fill(LOBBY_SELECTORS.customWords, words.join(", "));
  await a.page.press(LOBBY_SELECTORS.customWords, "Tab"); // the game reads it on change
  await a.page.check(LOBBY_SELECTORS.customWordsOnly);
  step(`B joins ${inviteUrl}`);
  await b.page.goto(inviteUrl);
  await b.page.fill(LOBBY_SELECTORS.nameInput, NAMES.B);
  await pressInPage(b.page.locator(LOBBY_SELECTORS.play));
  await b.page.locator(SELECTORS.gameRoot).waitFor({ state: "visible", timeout: 60_000 });
  await a.page.waitForTimeout(1_000); // let A's lobby list B
  await pressInPage(a.page.locator(LOBBY_SELECTORS.startGame));
}

/**
 * A button of the lobby or a word to choose, pressed from inside the page: skribbl.io's adverts at times
 * cover them, or push them out of the window.
 */
export async function pressInPage(button: Locator): Promise<void> {
  await button.waitFor({ state: "visible" });
  await button.evaluate((element) => (element as HTMLElement).click());
}

export async function openPlayer(
  context: BrowserContext,
  name: PlayerName,
  errors: ConsoleError[],
  phase: () => string,
): Promise<Player> {
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    errors.push({
      player: name,
      phase: phase(),
      text: message.text(),
      source: message.location().url,
    });
  });
  page.on("crash", () => step(`${name}'s page crashed`));
  page.on("pageerror", (error) => {
    errors.push({
      player: name,
      phase: phase(),
      text: `${error.name}: ${error.message}`,
      source: page.url(),
    });
  });
  return { name, page };
}

export async function serviceWorker(context: BrowserContext, extensionId: string): Promise<Worker> {
  const ours = (worker: Worker) => worker.url().startsWith(`chrome-extension://${extensionId}/`);
  return (
    context.serviceWorkers().find(ours) ??
    (await context.waitForEvent("serviceworker", { predicate: ours, timeout: 10_000 }))
  );
}

/** Installing opens welcome.html; closed so B's game tabs are in front. */
export async function closeWelcomeTab(context: BrowserContext, extensionId: string): Promise<void> {
  const url = `chrome-extension://${extensionId}/welcome.html`;
  const page =
    context.pages().find((p) => p.url() === url) ??
    (await context
      .waitForEvent("page", { predicate: (p) => p.url() === url, timeout: 5_000 })
      .catch(() => null));
  await page?.close();
}

/** The API origin the build asks permission for: the one its background fetches. */
export async function readApiBase(): Promise<string> {
  const manifest = JSON.parse(await readFile(join(EXTENSION_DIR, "manifest.json"), "utf8")) as {
    host_permissions: string[];
  };
  const origin = manifest.host_permissions.find((o) => !o.includes("skribbl.io"));
  if (!origin) throw new Error("the build has no API host permission");
  return origin.replace(/\/\*$/, "");
}

/** What the API says of each word: its source, or "none". */
export async function classify(
  apiBase: string,
  words: readonly string[],
): Promise<Map<string, Kind>> {
  const unique = [...new Set(words)];
  const kinds = new Map<string, Kind>();
  for (let i = 0; i < unique.length; i += 10) {
    const batch = unique.slice(i, i + 10);
    const url = `${apiBase}/api/v1/resolve?words=${batch.map(encodeURIComponent).join(",")}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const body = (await response.json()) as ResolveResponse;
    body.results.forEach((result, j) => {
      kinds.set(batch[j] ?? "", result.drawable ? result.source : "none");
    });
  }
  return kinds;
}

/** Matches an element whose whole text is `text`, case kept. */
export function exactText(text: string): RegExp {
  return new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`);
}

/** Messages of `type` the background got between `from` and `to`; null if the probe is gone. */
export async function countMessages(
  worker: Worker,
  type: string,
  from: number,
  to: number,
): Promise<number | null> {
  const probe = await worker.evaluate(readProbe);
  if (probe === null) {
    await worker.evaluate(installProbe);
    return null;
  }
  return probe.messages.filter((m) => m.type === type && m.at >= from && m.at <= to).length;
}

/** Polls B's status in session storage every 100 ms, keeping each change. */
export function pollStatus(worker: Worker, since: number) {
  const timeline: { atMs: number; status: Status | null }[] = [];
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
    /** The turn's final status: one that isn't still `before`, the status before the pick. */
    async final(timeoutMs: number, before: Status | null): Promise<Status | null> {
      for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(100)) {
        const last = timeline.at(-1)?.status;
        const fresh =
          JSON.stringify(last) !== JSON.stringify(before) ||
          timeline.some((entry) => entry.status && !FINAL_STATUSES.includes(entry.status.kind));
        if (last && FINAL_STATUSES.includes(last.kind) && fresh) return last;
      }
      return timeline.at(-1)?.status ?? null;
    },
    stop() {
      running = false;
      return loop;
    },
  };
}

/** The player who is offered words: spec 07 §3's conditions, on any visible word. */
export async function waitForWordChoice(players: Player[], timeoutMs: number): Promise<Player> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(250)) {
    for (const player of players) {
      const showing = await player.page.evaluate(choiceShowing, {
        selectors: SELECTORS,
        hiddenClass: TOOLBAR_HIDDEN_CLASS,
      });
      if (showing) return player;
    }
  }
  throw new Error(`no player was offered words within ${timeoutMs / 1000} s`);
}

/** After a turn: the offered words stay in the page until the next state (spec 07 §2). */
export async function waitForChoiceGone(player: Player): Promise<void> {
  for (const deadline = Date.now() + 10_000; Date.now() < deadline; await sleep(200)) {
    const showing = await player.page.evaluate(choiceShowing, {
      selectors: SELECTORS,
      hiddenClass: TOOLBAR_HIDDEN_CLASS,
    });
    if (!showing) return;
  }
}

/** Polls until spec 02 §2's three conditions hold for this player. */
export async function waitForTurn(player: Player, timeoutMs: number): Promise<PageState> {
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

/** True once the drawer's toolbar is hidden again: the turn is over. */
export async function waitForTurnEnd(drawer: Player, timeoutMs: number): Promise<boolean> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(150)) {
    const state = await drawer.page.evaluate(readPageState, {
      selectors: SELECTORS,
      hiddenClass: TOOLBAR_HIDDEN_CLASS,
    });
    if (state.wrapperToolbarHidden) return true;
  }
  return false;
}

// ---- Page and worker functions: run in the browser, so self-contained (see the note at the top). ----

/** The service worker's `chrome`, for the calls the worker functions make. */
declare const chrome: {
  storage: {
    sync: {
      get(key: string): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
    session: { get(key: string): Promise<Record<string, unknown>> };
  };
  runtime: { onMessage: { addListener(listener: (message: unknown) => void): void } };
};

export function writeSettings(settings: Settings): Promise<void> {
  return chrome.storage.sync.set({ settings });
}

/** The settings as they are stored: undefined if none are. */
export async function readSettings(): Promise<Partial<Settings> | undefined> {
  const { settings } = await chrome.storage.sync.get("settings");
  return settings as Partial<Settings> | undefined;
}

export async function readStatus(): Promise<Status | null> {
  const { status } = await chrome.storage.session.get("status");
  return (status as Status | undefined) ?? null;
}

/**
 * Records every message the background gets and every fetch it makes, from now on. Kept on the
 * worker's global, so a restarted worker has none (`readProbe` gives null).
 */
export function installProbe(): number {
  const scope = globalThis as unknown as { __autosketchProbe?: Probe };
  if (scope.__autosketchProbe) return scope.__autosketchProbe.installedAt;
  const probe: Probe = { installedAt: Date.now(), messages: [], fetches: [] };
  scope.__autosketchProbe = probe;
  chrome.runtime.onMessage.addListener((message) => {
    const { type, status } = (message ?? {}) as { type?: unknown; status?: { kind: string } };
    probe.messages.push({ type: String(type), status: status?.kind, at: Date.now() });
  });
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    probe.fetches.push({ url, at: Date.now() });
    return original(input, init);
  };
  return probe.installedAt;
}

export function readProbe(): Probe | null {
  return (globalThis as unknown as { __autosketchProbe?: Probe }).__autosketchProbe ?? null;
}

export type PageState = {
  gameRootDisplayed: boolean;
  wrapperToolbarHidden: boolean;
  wordText: string;
  wordTextDisplayed: boolean;
};

export function readPageState(args: {
  selectors: typeof SELECTORS;
  hiddenClass: string;
}): PageState {
  const { selectors } = args;
  const displayed = (element: Element | null) =>
    element !== null && getComputedStyle(element).display !== "none";
  const word = document.querySelector(selectors.wordText);
  return {
    gameRootDisplayed: displayed(document.querySelector(selectors.gameRoot)),
    wrapperToolbarHidden:
      document.querySelector(selectors.wrapper)?.classList.contains(args.hiddenClass) ?? false,
    wordText: word?.textContent?.trim() ?? "",
    wordTextDisplayed: displayed(word),
  };
}

/** Spec 07 §3's conditions 1–3, and at least one offered word displayed. */
export function choiceShowing(args: { selectors: typeof SELECTORS; hiddenClass: string }): boolean {
  const { selectors } = args;
  const displayed = (element: Element | null) =>
    element !== null && getComputedStyle(element).display !== "none";
  return (
    displayed(document.querySelector(selectors.gameRoot)) &&
    (document.querySelector(selectors.wrapper)?.classList.contains(args.hiddenClass) ?? false) &&
    displayed(document.querySelector(selectors.wordChoices)) &&
    [...document.querySelectorAll(selectors.wordChoice)].some(displayed)
  );
}

/** Pixels not pure white, of them near black, and the non-white ones in each half. */
export function readInk(selector: string): Ink {
  const canvas = document.querySelector<HTMLCanvasElement>(selector);
  const context = canvas?.getContext("2d");
  if (!canvas || !context) throw new Error("no canvas or 2D context");
  const { width, height } = canvas;
  const data = context.getImageData(0, 0, width, height).data;
  const ink = { nonWhite: 0, black: 0, left: 0, right: 0 };
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4] ?? 255;
    const g = data[i * 4 + 1] ?? 255;
    const b = data[i * 4 + 2] ?? 255;
    if (r === 255 && g === 255 && b === 255) continue;
    ink.nonWhite++;
    if (Math.max(r, g, b) < 80) ink.black++;
    if (i % width < width / 2) ink.left++;
    else ink.right++;
  }
  return ink;
}

export function readText(selector: string): string {
  return (document.querySelector<HTMLElement>(selector)?.innerText ?? "").trim();
}
