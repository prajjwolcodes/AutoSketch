// Live check for v1.1 (T8.11 in docs/TASKS.md; spec 07 §9 and spec 06 §3's v1.1 lines). Two games on
// the real skribbl.io, in private rooms: player A in a plain browser, player B with the built
// extension, switch ON, against an API that serves the icon data.
//
// Game 1, Normal mode, custom words only, 5 words offered. The list mixes icon words, Quick, Draw!
// words and words with no drawing. On each of B's choices the script asks the API itself which
// offered words are drawable, checks B's marks against that (spec 07 §4), screenshots the choice,
// picks a word and checks that no mark is left. B's turns, in the order the offers allow:
// - an icon word: drawn, and A guesses it;
// - a Quick, Draw! word: drawn, and A guesses it;
// - a choice with the switch OFF (B's third turn, or sooner once the others are done): no mark, no
//   message to the background, no API request, nothing drawn;
// - a word with no drawing: no-match, nothing drawn.
// Between the games, the popup's "Missed words" (spec 07 §7): the no-match turn word is there with
// its turn dot, Copy and Clear work. The About line's icon credits and its licence link are checked.
// Game 2, Combination mode, 2 rounds: nothing is marked or sent while B chooses; a pair of drawable
// words is drawn side by side (ink in both halves of the canvas); a pair with a word with no drawing
// gets no-match and nothing is drawn, and that word shows in "Missed words" as a turn word.
// A's turns in between: A picks, B types the word in the chat.
//
// Not part of `pnpm test`: it needs the network and opens two browser windows for about 5 minutes.
// Run it against a local API built from this checkout, since production has no icons before T8.12:
//   1. pnpm --filter api build, then `next start --port 3001` in apps/api;
//   2. WXT_API_BASE=http://localhost:3001 pnpm --filter extension e2e:v11 (builds the extension).
// The API base is read from the build's manifest. Output goes to e2e/out/v11/ (gitignored;
// E2E_OUT=<name> writes to e2e/out/<name>/ instead): a PNG per step and results.json.
// Exit code 1 if any verdict in results.json is false. E2E_CHANNEL=msedge runs it in Edge.
//
// It runs on Node's built-in type stripping. Playwright sends the page and worker functions at the
// bottom to the browser as text, so each must be self-contained: no imports, no calls to other
// functions in this file.
import type { ResolveResponse, Settings, Status } from "@autosketch/shared";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page, type Worker } from "playwright";
// The package's index re-exports without file extensions, which Node can't load.
import { DEFAULT_SETTINGS } from "../../../packages/shared/src/settings.ts";
import {
  COMBINATION_JOINER,
  LOBBY_SELECTORS,
  SELECTORS,
  TOOLBAR_HIDDEN_CLASS,
  WORD_MODES,
} from "../src/skribbl/selectors.ts";

const SITE = "https://skribbl.io/";
const OUT_NAME = process.env.E2E_OUT ?? "v11";
if (!/^[\w-]+$/.test(OUT_NAME)) throw new Error(`E2E_OUT must be a plain folder name: ${OUT_NAME}`);
/** Emptied at the start of each run, so no shot from an earlier run is left in it. */
const OUT_DIR = fileURLToPath(new URL(`./out/${OUT_NAME}/`, import.meta.url));
const EXTENSION_DIR = fileURLToPath(new URL("../.output/chrome-mv3/", import.meta.url));
const CHANNEL = process.env.E2E_CHANNEL ?? "chrome";
const VIEWPORT = { width: 1200, height: 800 };
const NAMES = { A: "AutoSketch A", B: "AutoSketch B" } as const;

type Kind = "icons" | "quickdraw" | "none";
/** 10 entries, the game's minimum (spec 02 §9). Checked against the API before the games start. */
const WORDS: Record<Kind, readonly string[]> = {
  icons: ["lock", "cable car", "rocking chair", "steering wheel"],
  quickdraw: ["cat", "bicycle", "tree"],
  none: ["Wales", "invincible", "detergent"],
};
const WORDS_FIELD = Object.values(WORDS).flat().join(", ");
/** B's turns in game 1 that the script wants, besides the OFF choice. */
const GAME1_KINDS: readonly Kind[] = ["icons", "quickdraw", "none"];
/** Game 1: 5 rounds is one turn of slack for B. */
const GAME1_ROUNDS = "5";
/** Game 2's draw time: a turn whose guess isn't accepted runs out this soon. */
const GAME2_DRAW_TIME = "60";
const B_SETTINGS: Settings = { ...DEFAULT_SETTINGS, enabled: true, speed: "fast" };
/** How long an OFF choice is watched for marks or messages: well past an ON choice's answer. */
const OFF_WATCH_MS = 3_000;
/** How long a Combination choice is watched for marks or messages before B picks. */
const COMBINATION_WATCH_MS = 1_500;
/** Wait after the final status before reading the canvases: A's copy is sent over the network. */
const SETTLE_MS = 1_500;
const FINAL_STATUSES: readonly Status["kind"][] = [
  "done",
  "no-match",
  "no-time",
  "late-start",
  "aborted",
  "error",
];
/** Green of the marks (spec 05 §3, spec 07 §4), as computed styles write it. */
const MARK_GREEN = "34, 197, 94";

type PlayerName = keyof typeof NAMES;
type Player = { name: PlayerName; page: Page };
type ConsoleError = { player: string; phase: string; text: string; source: string };
type Probe = {
  installedAt: number;
  messages: { type: string; at: number }[];
  fetches: { url: string; at: number }[];
};
type ChoiceWord = { text: string; visible: boolean; mark: string | null };
type ChoiceState = {
  words: ChoiceWord[];
  style: boolean;
  look: { boxShadow: string; afterContent: string; afterBackground: string } | null;
};
type Ink = { nonWhite: number; black: number; left: number; right: number };
type TurnRecord = {
  game: 1 | 2;
  drawer: PlayerName;
  plan: string;
  offered: { text: string; kind: Kind; mark: string | null; visible: boolean }[];
  word: string;
  wordShown: string;
  resolveMessages: number | null;
  marksAfterPick: number;
  styleAfterPick: boolean;
  look: ChoiceState["look"];
  final: Status | null;
  timeline: { atMs: number; status: Status | null }[];
  ink: { A: Ink; B: Ink } | null;
  guess: string | null;
  guessedInChat: boolean;
  shots: string[];
};
type OffRecord = {
  offered: string[];
  marks: number;
  style: boolean;
  messages: string[];
  fetches: string[];
  probeIntact: boolean;
  word: string;
  final: Status | null;
  ink: { A: Ink; B: Ink };
  guessedInChat: boolean;
  shots: string[];
};
type MissedCheck = {
  shown: boolean;
  count: string;
  items: { word: string; turn: boolean }[];
  copyNote: string;
  clipboard: string | null;
  fallbackText: string | null;
  afterClear: { shown: boolean; count: string };
  iconCredits: string;
  licencesHref: string | null;
  shot: string;
};

let phase = "setup";
const startedAt = Date.now();
const step = (text: string) =>
  console.log(`[${((Date.now() - startedAt) / 1000).toFixed(1)}s] ${text}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<number> {
  await access(join(EXTENSION_DIR, "manifest.json")).catch(() => {
    throw new Error(`no build in ${EXTENSION_DIR}: run pnpm --filter extension build`);
  });
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const markAttribute = await wordChoiceConstant("MARK_ATTRIBUTE");
  const styleId = await wordChoiceConstant("STYLE_ID");
  const apiBase = await readApiBase();
  const health = (await (await fetch(`${apiBase}/api/health`)).json()) as Record<string, unknown>;
  step(`API ${apiBase}: ${JSON.stringify(health)}`);
  const listKinds = await classify(apiBase, Object.values(WORDS).flat());
  const wordsAsPlanned = Object.entries(WORDS).every(([kind, words]) =>
    words.every((word) => listKinds.get(word) === kind),
  );
  step(`custom words "${WORDS_FIELD}": as planned on the API: ${wordsAsPlanned}`);
  if (!wordsAsPlanned) throw new Error(`the API classifies the words otherwise: ${[...listKinds]}`);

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
    const worker = await serviceWorker(contextB, extensionId);
    worker.on("console", (message) => {
      if (message.type() === "error") {
        errors.push({
          player: "B service worker",
          phase,
          text: message.text(),
          source: message.location().url,
        });
      }
    });
    await closeWelcomeTab(contextB, extensionId);
    await worker.evaluate(writeSettings, B_SETTINGS);
    await worker.evaluate(installProbe);
    step(`B loaded the extension ${extensionId}; switch ON, speed fast`);
    const contextA = await browserA.newContext({ viewport: VIEWPORT });

    // ---- Game 1: Normal mode.
    phase = "game 1";
    let a = await openPlayer(contextA, "A", errors);
    let b = await openPlayer(contextB, "B", errors);
    await setUpRoom(a, b, { mode: WORD_MODES.normal, rounds: GAME1_ROUNDS, drawTime: null });
    const game1: TurnRecord[] = [];
    const wanted = new Set<Kind>(GAME1_KINDS);
    const onChoiceUndrawable = new Set<string>();
    let off: OffRecord | null = null;
    let offPending = false;
    let bTurns = 0;
    while (wanted.size > 0 || off === null) {
      const drawer = await waitForWordChoice([a, b], 120_000);
      if (drawer.name === "A") {
        await playOthersTurn(a, b, false);
        continue;
      }
      bTurns++;
      if (bTurns > Number(GAME1_ROUNDS)) throw new Error("game 1 ran out of B's turns");
      if (offPending) {
        phase = "game 1, OFF choice";
        off = await playOffChoice(a, b, worker, { markAttribute, styleId, turn: bTurns });
        offPending = false;
        await worker.evaluate(writeSettings, B_SETTINGS);
        step("B's switch back ON");
        phase = "game 1";
      } else {
        const turn = await playOnChoice(a, b, worker, apiBase, {
          markAttribute,
          styleId,
          wanted,
          turn: bTurns,
        });
        game1.push(turn);
        for (const word of turn.offered)
          if (word.kind === "none") onChoiceUndrawable.add(word.text);
        const planned = GAME1_KINDS.find((kind) => kind === turn.plan);
        if (planned) wanted.delete(planned);
        const onTurns = game1.length;
        if (off === null && (onTurns >= 2 || wanted.size === 0)) {
          // Before A's turn, so the switch is OFF by the time B's next choice shows.
          await worker.evaluate(writeSettings, { ...B_SETTINGS, enabled: false });
          await worker.evaluate(installProbe);
          offPending = true;
          step("B's switch OFF for B's next choice");
        }
      }
    }

    phase = "between games";
    const missed1 = await checkMissed(contextB, extensionId, "missed-1.png", true);
    step(`popup after game 1: ${JSON.stringify(missed1)}`);
    const notice = missed1.licencesHref
      ? await fetch(missed1.licencesHref).then(async (response) => ({
          status: response.status,
          text: await response.text(),
        }))
      : null;

    // ---- Game 2: Combination mode, on new pages.
    phase = "game 2";
    await a.page.close();
    await b.page.close();
    a = await openPlayer(contextA, "A", errors);
    b = await openPlayer(contextB, "B", errors);
    await setUpRoom(a, b, {
      mode: WORD_MODES.combination,
      rounds: "2",
      drawTime: GAME2_DRAW_TIME,
    });
    const game2: TurnRecord[] = [];
    const pairs = ["pair", "pair-none"];
    let bTurns2 = 0;
    while (pairs.length > 0) {
      const drawer = await waitForWordChoice([a, b], 120_000);
      if (drawer.name === "A") {
        await playOthersTurn(a, b, true);
        continue;
      }
      bTurns2++;
      if (bTurns2 > 2) throw new Error("game 2 ran out of B's turns");
      const turn = await playCombinationChoice(a, b, worker, apiBase, {
        markAttribute,
        styleId,
        pairs,
        turn: bTurns2,
      });
      game2.push(turn);
      pairs.splice(pairs.indexOf(turn.plan), 1);
    }
    phase = "after games";
    const missed2 = await checkMissed(contextB, extensionId, "missed-2.png", false);
    step(`popup after game 2: ${JSON.stringify(missed2)}`);

    // ---- Verdicts.
    const kindTurn = (kind: Kind) => game1.find((turn) => turn.plan === kind) ?? null;
    const icon = kindTurn("icons");
    const quickdraw = kindTurn("quickdraw");
    const none = kindTurn("none");
    const pair = game2.find((turn) => turn.plan === "pair") ?? null;
    const pairNone = game2.find((turn) => turn.plan === "pair-none") ?? null;
    const drawnAndGuessed = (turn: TurnRecord | null) =>
      turn !== null &&
      turn.final?.kind === "done" &&
      turn.ink !== null &&
      turn.ink.A.black > 0 &&
      turn.ink.B.black > 0 &&
      turn.guessedInChat;
    const blank = (ink: { A: Ink; B: Ink } | null) =>
      ink !== null && ink.A.nonWhite === 0 && ink.B.nonWhite === 0;
    const noneWord = none?.word ?? "";
    const pairNoneMissing =
      pairNone?.word
        .split(COMBINATION_JOINER)
        .find((part) => pairNone.offered.find((w) => w.text === part)?.kind === "none") ?? "";
    const same = (p: string, q: string) => p.toLowerCase() === q.toLowerCase();
    const undrawableSeen = [...onChoiceUndrawable];
    const extensionErrors = errors.filter(
      (error) => error.source.startsWith("chrome-extension://") || /autosketch/i.test(error.text),
    );
    const missedText = missed1.items.map((item) => item.word).join("\n");
    // The Windows clipboard gives the lines back with CRLF.
    const lines = (text: string | null) => text?.replace(/\r\n/g, "\n") ?? null;
    const verdict = {
      wordsAsPlanned,
      marksMatchApi: game1.every((turn) =>
        turn.offered.every((w) => w.mark === (w.kind === "none" ? null : w.kind)),
      ),
      marksStyled: game1.some(
        (turn) =>
          turn.look !== null &&
          turn.look.boxShadow.includes(MARK_GREEN) &&
          turn.look.afterBackground.includes("data:image/svg+xml"),
      ),
      oneResolvePerChoice: game1.every((turn) => turn.resolveMessages === 1),
      marksGoneAfterPick: game1.every((turn) => turn.marksAfterPick === 0 && !turn.styleAfterPick),
      iconDrawnAndGuessed: drawnAndGuessed(icon),
      quickDrawDrawnAndGuessed: drawnAndGuessed(quickdraw),
      offNoMarksNoRequest:
        off !== null &&
        off.probeIntact &&
        off.marks === 0 &&
        !off.style &&
        off.messages.length === 0 &&
        off.fetches.length === 0,
      offNothingDrawn: off !== null && blank(off.ink) && off.final?.kind !== "drawing",
      noMatchTurn: none !== null && none.final?.kind === "no-match" && blank(none.ink),
      missedListed:
        missed1.shown &&
        missed1.items.some((item) => same(item.word, noneWord) && item.turn) &&
        missed1.items.every((item) => undrawableSeen.some((word) => same(word, item.word))),
      missedCopy:
        (missed1.copyNote === "Copied" &&
          (missed1.clipboard === null || lines(missed1.clipboard) === missedText)) ||
        lines(missed1.fallbackText) === missedText,
      missedClear: !missed1.afterClear.shown && missed1.afterClear.count === "0",
      iconCredits:
        /Tabler/.test(missed1.iconCredits) &&
        /Lucide/.test(missed1.iconCredits) &&
        /Phosphor/.test(missed1.iconCredits) &&
        missed1.licencesHref === `${apiBase}/data/icons/NOTICE.txt` &&
        notice?.status === 200 &&
        ["Tabler Icons", "Lucide", "Phosphor"].every((name) => notice.text.includes(name)),
      combinationNotMarked: game2.every(
        (turn) =>
          turn.offered.every((w) => w.mark === null) &&
          !turn.styleAfterPick &&
          turn.resolveMessages === 0,
      ),
      combinationSideBySide:
        pair !== null &&
        pair.final?.kind === "done" &&
        pair.wordShown === pair.word &&
        pair.ink !== null &&
        [pair.ink.A, pair.ink.B].every((ink) => ink.left > 0 && ink.right > 0),
      combinationNoMatch:
        pairNone !== null &&
        pairNone.final?.kind === "no-match" &&
        pairNone.wordShown === pairNone.word &&
        blank(pairNone.ink),
      combinationMissed:
        missed2.items.length === 1 &&
        same(missed2.items[0]?.word ?? "", pairNoneMissing) &&
        pairNoneMissing !== "" &&
        missed2.items[0]?.turn === true,
      noExtensionErrors: extensionErrors.length === 0,
    };
    const results = {
      date: new Date().toISOString(),
      browser: `${CHANNEL} ${contextB.browser()!.version()}`,
      extension: { id: extensionId, apiBase, settings: B_SETTINGS, markAttribute, styleId },
      health,
      customWords: WORDS,
      game1,
      off,
      game2,
      missed1,
      missed2,
      notice: notice ? { status: notice.status, length: notice.text.length } : null,
      consoleErrors: errors,
      verdict,
    };
    await writeFile(`${OUT_DIR}results.json`, `${JSON.stringify(results, null, 2)}\n`);
    console.log("\n=== Verdict");
    for (const [name, ok] of Object.entries(verdict))
      console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
    console.log(`console errors: ${errors.length} (from the extension: ${extensionErrors.length})`);
    console.log(`output: ${OUT_DIR}`);
    return Object.values(verdict).every(Boolean) ? 0 : 1;
  } finally {
    await contextB.close();
    await browserA.close();
    await rm(profileB, { recursive: true, force: true }).catch(() => {});
  }
}

// ---- Turns.

type ChoiceOptions = { markAttribute: string; styleId: string; turn: number };

/** B chooses with the switch ON in game 1: marks, then the pick, the drawing and A's guess. */
async function playOnChoice(
  a: Player,
  b: Player,
  worker: Worker,
  apiBase: string,
  options: ChoiceOptions & { wanted: ReadonlySet<Kind> },
): Promise<TurnRecord> {
  const choiceSeenAt = Date.now();
  const texts = (await readChoiceState(b.page, options)).words.map((word) => word.text);
  const kinds = await classify(apiBase, texts);
  const expected = texts.filter((text) => kinds.get(text) !== "none").length;
  const state = await waitForMarks(b.page, options, expected, 5_000);
  const offered = state.words.map((word) => ({ ...word, kind: kinds.get(word.text) ?? "none" }));
  const plan = GAME1_KINDS.find(
    (kind) => options.wanted.has(kind) && offered.some((w) => w.kind === kind),
  );
  const index = plan ? offered.findIndex((w) => w.kind === plan) : 0;
  const word = offered[index]?.text ?? "";
  const prefix = `g1-turn${options.turn}`;
  const shots = [`${prefix}-choice.png`, `${prefix}-choice-page.png`];
  await b.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shots[0]}` });
  await b.page.screenshot({ path: `${OUT_DIR}${shots[1]}` });
  step(
    `B's choice ${options.turn}: ${offered.map((w) => `${w.text} [${w.kind}, mark ${w.mark}]`).join(" / ")}; ` +
      `B picks "${word}" (${plan ?? "nothing wanted is offered"})`,
  );
  const before = await worker.evaluate(readStatus);
  const pickAt = Date.now();
  await b.page.locator(SELECTORS.wordChoice).nth(index).click();
  const resolveMessages = await countMessages(
    worker,
    "RESOLVE_WORDS",
    choiceSeenAt - 2_000,
    pickAt,
  );
  const turnState = await waitForTurn(b, 10_000);
  const afterPick = await readChoiceState(b.page, options);
  const played = await finishBTurn(a, b, worker, before, `${prefix}-${plan ?? "other"}`, [word]);
  return {
    game: 1,
    drawer: "B",
    plan: plan ?? "other",
    offered,
    word,
    wordShown: turnState.wordText,
    resolveMessages,
    marksAfterPick: afterPick.words.filter((w) => w.mark !== null).length,
    styleAfterPick: afterPick.style,
    look: state.look,
    ...played,
    shots: [...shots, ...played.shots],
  };
}

/** B chooses with the switch OFF: nothing marked, sent or drawn. */
async function playOffChoice(
  a: Player,
  b: Player,
  worker: Worker,
  options: ChoiceOptions,
): Promise<OffRecord> {
  const watchFrom = Date.now() - 2_000;
  await sleep(OFF_WATCH_MS);
  const state = await readChoiceState(b.page, options);
  const index = Math.max(
    0,
    state.words.findIndex((w) => !WORDS.none.includes(w.text)),
  );
  const word = state.words[index]?.text ?? "";
  const shots = [`g1-turn${options.turn}-off-choice.png`];
  await b.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shots[0]}` });
  step(
    `B's choice ${options.turn}, switch OFF: ${state.words.map((w) => w.text).join(" / ")}; ` +
      `marks ${state.words.filter((w) => w.mark !== null).length}; B picks "${word}"`,
  );
  await b.page.locator(SELECTORS.wordChoice).nth(index).click();
  await waitForTurn(b, 10_000);
  await sleep(OFF_WATCH_MS); // the extension's start delay is shorter than this
  const probe = await worker.evaluate(readProbe);
  const final = await worker.evaluate(readStatus);
  const ink = {
    A: await a.page.evaluate(readInk, SELECTORS.canvas),
    B: await b.page.evaluate(readInk, SELECTORS.canvas),
  };
  shots.push(`g1-turn${options.turn}-off-canvas-B.png`);
  await b.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shots[1]}` });
  const guessed = await guess(a, b, [word]);
  return {
    offered: state.words.map((w) => w.text),
    marks: state.words.filter((w) => w.mark !== null).length,
    style: state.style,
    messages: (probe?.messages ?? []).filter((m) => m.at >= watchFrom).map((m) => m.type),
    fetches: (probe?.fetches ?? [])
      .filter((f) => f.at >= watchFrom && f.url.includes("/api/"))
      .map((f) => f.url),
    probeIntact: probe !== null && probe.installedAt < watchFrom,
    word,
    final,
    ink,
    guessedInChat: guessed.inChat,
    shots,
  };
}

/** B chooses two words in Combination mode, as the plan at the head of `pairs` needs. */
async function playCombinationChoice(
  a: Player,
  b: Player,
  worker: Worker,
  apiBase: string,
  options: ChoiceOptions & { pairs: readonly string[] },
): Promise<TurnRecord> {
  const choiceSeenAt = Date.now();
  await sleep(COMBINATION_WATCH_MS);
  const state = await readChoiceState(b.page, options);
  const kinds = await classify(
    apiBase,
    state.words.map((w) => w.text),
  );
  const offered = state.words.map((w) => ({ ...w, kind: kinds.get(w.text) ?? "none" }));
  const firsts = offered.filter((w) => w.visible);
  const seconds = offered.filter((w) => !w.visible);
  const drawable = (w: { kind: Kind }) => w.kind !== "none";
  const byPreference = (list: typeof offered, prefer: Kind) =>
    list.find((w) => w.kind === prefer) ?? list.find(drawable);
  let pick: { plan: string; first: string; second: string } | null = null;
  for (const plan of options.pairs) {
    if (plan === "pair") {
      const first = byPreference(firsts, "icons");
      const second = first && byPreference(seconds, first.kind === "icons" ? "quickdraw" : "icons");
      if (first && second) pick = { plan, first: first.text, second: second.text };
    } else {
      const first = byPreference(firsts, "icons");
      const second = seconds.find((w) => w.kind === "none");
      const firstNone = firsts.find((w) => w.kind === "none");
      const secondDrawable = seconds.find(drawable);
      if (first && second) pick = { plan, first: first.text, second: second.text };
      else if (firstNone && secondDrawable) {
        pick = { plan, first: firstNone.text, second: secondDrawable.text };
      }
    }
    if (pick) break;
  }
  if (pick === null) throw new Error(`no planned pair in ${JSON.stringify(offered)}`);
  const prefix = `g2-turn${options.turn}`;
  const shots = [`${prefix}-choice-first.png`];
  await b.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shots[0]}` });
  step(
    `B's Combination choice ${options.turn}: first ${firsts.map((w) => w.text).join(" / ")}, ` +
      `second ${seconds.map((w) => w.text).join(" / ")}; B picks "${pick.first}" and "${pick.second}" (${pick.plan})`,
  );
  const words = b.page.locator(SELECTORS.wordChoice);
  await words
    .filter({ visible: true })
    .filter({ hasText: exactText(pick.first) })
    .first()
    .click();
  const second = words
    .filter({ visible: true })
    .filter({ hasText: exactText(pick.second) })
    .first();
  await second.waitFor({ state: "visible", timeout: 5_000 });
  shots.push(`${prefix}-choice-second.png`);
  await b.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shots[1]}` });
  const secondState = await readChoiceState(b.page, options);
  const before = await worker.evaluate(readStatus);
  const pickAt = Date.now();
  await second.click();
  const resolveMessages = await countMessages(
    worker,
    "RESOLVE_WORDS",
    choiceSeenAt - 2_000,
    pickAt,
  );
  const turnState = await waitForTurn(b, 10_000);
  const afterPick = await readChoiceState(b.page, options);
  const word = `${pick.first}${COMBINATION_JOINER}${pick.second}`;
  const played = await finishBTurn(
    a,
    b,
    worker,
    before,
    `${prefix}-${pick.plan}`,
    guessVariants(word),
  );
  return {
    game: 2,
    drawer: "B",
    plan: pick.plan,
    offered: offered.map((w, i) => ({
      ...w,
      // A mark on either round of the choice counts.
      mark: w.mark ?? secondState.words[i]?.mark ?? null,
    })),
    word,
    wordShown: turnState.wordText,
    resolveMessages,
    marksAfterPick: afterPick.words.filter((w) => w.mark !== null).length,
    styleAfterPick: afterPick.style || secondState.style,
    look: null,
    ...played,
    shots: [...shots, ...played.shots],
  };
}

/** After B's pick: the status, screenshots and ink, then A's guess ends the turn. */
async function finishBTurn(
  a: Player,
  b: Player,
  worker: Worker,
  before: Status | null,
  prefix: string,
  guesses: readonly string[],
): Promise<Pick<TurnRecord, "final" | "timeline" | "ink" | "guess" | "guessedInChat" | "shots">> {
  const statuses = pollStatus(worker, Date.now());
  const final = await statuses.final(60_000, before);
  await sleep(SETTLE_MS);
  statuses.stop();
  const shots = [`${prefix}-canvas-B.png`, `${prefix}-canvas-A.png`, `${prefix}-page-B.png`];
  await b.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shots[0]}` });
  await a.page.locator(SELECTORS.canvas).screenshot({ path: `${OUT_DIR}${shots[1]}` });
  await b.page.screenshot({ path: `${OUT_DIR}${shots[2]}` });
  const ink = {
    A: await a.page.evaluate(readInk, SELECTORS.canvas),
    B: await b.page.evaluate(readInk, SELECTORS.canvas),
  };
  step(
    `B's status ${JSON.stringify(final)}; ink A ${JSON.stringify(ink.A)}, B ${JSON.stringify(ink.B)}`,
  );
  const guessed = await guess(a, b, guesses);
  return {
    final,
    timeline: statuses.timeline,
    ink,
    guess: guessed.word,
    guessedInChat: guessed.inChat,
    shots,
  };
}

/** A draws: A picks (two words in Combination mode), B guesses in the chat. */
async function playOthersTurn(a: Player, b: Player, combination: boolean): Promise<void> {
  const visible = () => a.page.locator(LOBBY_SELECTORS.wordChoice).filter({ visible: true });
  await visible().first().click();
  if (combination) {
    await sleep(600);
    await visible().first().click();
  }
  const state = await waitForTurn(a, 10_000);
  step(`A draws "${state.wordText}"; B guesses it`);
  const words = state.wordText.includes(COMBINATION_JOINER)
    ? guessVariants(state.wordText)
    : [state.wordText];
  await guess(b, a, words);
}

/** The forms a Combination word's guess might take; the first is the drawer's word as shown. */
function guessVariants(word: string): string[] {
  const [first = "", second = ""] = word.split(COMBINATION_JOINER);
  return [word, `${first} ${second}`, `${first}${second}`];
}

/**
 * The guesser types each form until the drawer's turn ends; then, if none was taken, waits for the
 * clock. `inChat`: the guesser's chat says the guesser guessed the word.
 */
async function guess(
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

// ---- Setup and waiting.

async function setUpRoom(
  a: Player,
  b: Player,
  settings: { mode: string; rounds: string; drawTime: string | null },
): Promise<void> {
  step(`A creates a private room: ${JSON.stringify(settings)}, custom words only`);
  await a.page.goto(SITE);
  await a.page.fill(LOBBY_SELECTORS.nameInput, NAMES.A);
  await a.page.click(LOBBY_SELECTORS.createRoom);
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
  await a.page.fill(LOBBY_SELECTORS.customWords, WORDS_FIELD);
  await a.page.press(LOBBY_SELECTORS.customWords, "Tab"); // the game reads it on change
  await a.page.check(LOBBY_SELECTORS.customWordsOnly);
  step(`B joins ${inviteUrl}`);
  await b.page.goto(inviteUrl);
  await b.page.fill(LOBBY_SELECTORS.nameInput, NAMES.B);
  await b.page.click(LOBBY_SELECTORS.play);
  await b.page.locator(SELECTORS.gameRoot).waitFor({ state: "visible", timeout: 60_000 });
  await a.page.waitForTimeout(1_000); // let A's lobby list B
  await a.page.click(LOBBY_SELECTORS.startGame);
}

async function openPlayer(
  context: BrowserContext,
  name: PlayerName,
  errors: ConsoleError[],
): Promise<Player> {
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    errors.push({ player: name, phase, text: message.text(), source: message.location().url });
  });
  page.on("pageerror", (error) => {
    errors.push({
      player: name,
      phase,
      text: `${error.name}: ${error.message}`,
      source: page.url(),
    });
  });
  return { name, page };
}

async function serviceWorker(context: BrowserContext, extensionId: string): Promise<Worker> {
  const ours = (worker: Worker) => worker.url().startsWith(`chrome-extension://${extensionId}/`);
  return (
    context.serviceWorkers().find(ours) ??
    (await context.waitForEvent("serviceworker", { predicate: ours, timeout: 10_000 }))
  );
}

/** Installing opens welcome.html; closed so B's game tabs are in front. */
async function closeWelcomeTab(context: BrowserContext, extensionId: string): Promise<void> {
  const url = `chrome-extension://${extensionId}/welcome.html`;
  const page =
    context.pages().find((p) => p.url() === url) ??
    (await context
      .waitForEvent("page", { predicate: (p) => p.url() === url, timeout: 5_000 })
      .catch(() => null));
  await page?.close();
}

/** The API origin the build asks permission for: the one its background fetches. */
async function readApiBase(): Promise<string> {
  const manifest = JSON.parse(await readFile(join(EXTENSION_DIR, "manifest.json"), "utf8")) as {
    host_permissions: string[];
  };
  const origin = manifest.host_permissions.find((o) => !o.includes("skribbl.io"));
  if (!origin) throw new Error("the build has no API host permission");
  return origin.replace(/\/\*$/, "");
}

/** A `export const NAME = "value";` of word-choice.ts, read as text (it can't be imported here). */
async function wordChoiceConstant(name: string): Promise<string> {
  const source = await readFile(
    fileURLToPath(new URL("../src/skribbl/word-choice.ts", import.meta.url)),
    "utf8",
  );
  const value = new RegExp(`export const ${name} = "([^"]+)";`).exec(source)?.[1];
  if (value === undefined) throw new Error(`word-choice.ts has no string constant ${name}`);
  return value;
}

/** What the API says of each word: its source, or "none". */
async function classify(apiBase: string, words: readonly string[]): Promise<Map<string, Kind>> {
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
function exactText(text: string): RegExp {
  return new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`);
}

function readChoiceState(page: Page, options: ChoiceOptions): Promise<ChoiceState> {
  return page.evaluate(readChoice, {
    choice: SELECTORS.wordChoice,
    attribute: options.markAttribute,
    styleId: options.styleId,
  });
}

/** Polls until `expected` words are marked (or the time is up), then reads the choice once more. */
async function waitForMarks(
  page: Page,
  options: ChoiceOptions,
  expected: number,
  timeoutMs: number,
): Promise<ChoiceState> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(100)) {
    const state = await readChoiceState(page, options);
    if (state.words.filter((w) => w.mark !== null).length >= expected) break;
  }
  // A late extra mark would show now; with none expected, give the answer time to come.
  await sleep(expected === 0 ? 2_000 : 300);
  return readChoiceState(page, options);
}

/** Messages of `type` the background got between `from` and `to`; null if the probe is gone. */
async function countMessages(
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
function pollStatus(worker: Worker, since: number) {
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
async function waitForWordChoice(players: Player[], timeoutMs: number): Promise<Player> {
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
async function waitForChoiceGone(player: Player): Promise<void> {
  for (const deadline = Date.now() + 10_000; Date.now() < deadline; await sleep(200)) {
    const showing = await player.page.evaluate(choiceShowing, {
      selectors: SELECTORS,
      hiddenClass: TOOLBAR_HIDDEN_CLASS,
    });
    if (!showing) return;
  }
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

/** True once the drawer's toolbar is hidden again: the turn is over. */
async function waitForTurnEnd(drawer: Player, timeoutMs: number): Promise<boolean> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(150)) {
    const state = await drawer.page.evaluate(readPageState, {
      selectors: SELECTORS,
      hiddenClass: TOOLBAR_HIDDEN_CLASS,
    });
    if (state.wrapperToolbarHidden) return true;
  }
  return false;
}

/** The popup page in a tab: the missed words, Copy (and Clear if asked), the icon credits. */
async function checkMissed(
  context: BrowserContext,
  extensionId: string,
  shot: string,
  tryButtons: boolean,
): Promise<MissedCheck> {
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent !== "…");
    await sleep(300);
    const details = page.locator("#missed");
    if (await details.isVisible()) await page.locator("#missed summary").click();
    await page.screenshot({ path: `${OUT_DIR}${shot}`, fullPage: true });
    const items = await page.locator("#missed-list li").evaluateAll((elements) =>
      elements.map((element) => ({
        word: element.firstChild?.textContent ?? "",
        turn: element.querySelector(".turn") !== null,
      })),
    );
    const shown = await details.isVisible();
    const count = (await page.locator("#missed-count").textContent()) ?? "";
    let copyNote = "";
    let clipboard: string | null = null;
    let fallbackText: string | null = null;
    let afterClear = { shown, count };
    if (tryButtons && shown) {
      await page.bringToFront();
      await page.locator("#missed-copy").click();
      await sleep(300);
      copyNote = (await page.locator("#missed-note").textContent()) ?? "";
      // Null where reading needs a permission an extension page can't be granted here.
      clipboard = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
      if (await page.locator("#missed-text").isVisible()) {
        fallbackText = await page.locator("#missed-text").inputValue();
      }
      await page.locator("#missed-clear").click();
      await sleep(300);
      afterClear = {
        shown: await details.isVisible(),
        count: (await page.locator("#missed-count").textContent()) ?? "",
      };
    }
    return {
      shown,
      count,
      items,
      copyNote,
      clipboard,
      fallbackText,
      afterClear,
      iconCredits: (await page.locator("#icon-credits").textContent()) ?? "",
      licencesHref: await page.locator("#icon-licences").getAttribute("href"),
      shot,
    };
  } finally {
    await page.close();
  }
}

// ---- Page and worker functions: run in the browser, so self-contained (see the note at the top). ----

/** The service worker's `chrome`, for the calls the worker functions make. */
declare const chrome: {
  storage: {
    sync: { set(items: Record<string, unknown>): Promise<void> };
    session: { get(key: string): Promise<Record<string, unknown>> };
  };
  runtime: { onMessage: { addListener(listener: (message: unknown) => void): void } };
};

function writeSettings(settings: Settings): Promise<void> {
  return chrome.storage.sync.set({ settings });
}

async function readStatus(): Promise<Status | null> {
  const { status } = await chrome.storage.session.get("status");
  return (status as Status | undefined) ?? null;
}

/**
 * Records every message the background gets and every fetch it makes, from now on. Kept on the
 * worker's global, so a restarted worker has none (`readProbe` gives null).
 */
function installProbe(): number {
  const scope = globalThis as unknown as { __autosketchProbe?: Probe };
  if (scope.__autosketchProbe) return scope.__autosketchProbe.installedAt;
  const probe: Probe = { installedAt: Date.now(), messages: [], fetches: [] };
  scope.__autosketchProbe = probe;
  chrome.runtime.onMessage.addListener((message) => {
    const type = (message as { type?: unknown } | null)?.type;
    probe.messages.push({ type: String(type), at: Date.now() });
  });
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    probe.fetches.push({ url, at: Date.now() });
    return original(input, init);
  };
  return probe.installedAt;
}

function readProbe(): Probe | null {
  return (globalThis as unknown as { __autosketchProbe?: Probe }).__autosketchProbe ?? null;
}

type PageState = {
  gameRootDisplayed: boolean;
  wrapperToolbarHidden: boolean;
  wordText: string;
  wordTextDisplayed: boolean;
};

function readPageState(args: { selectors: typeof SELECTORS; hiddenClass: string }): PageState {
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
function choiceShowing(args: { selectors: typeof SELECTORS; hiddenClass: string }): boolean {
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

function readChoice(args: { choice: string; attribute: string; styleId: string }): ChoiceState {
  const words = [...document.querySelectorAll<HTMLElement>(args.choice)].map((element) => ({
    text: element.textContent?.trim() ?? "",
    visible: getComputedStyle(element).display !== "none",
    mark: element.getAttribute(args.attribute),
  }));
  const marked = document.querySelector<HTMLElement>(`${args.choice}[${args.attribute}]`);
  const after = marked ? getComputedStyle(marked, "::after") : null;
  return {
    words,
    style: document.getElementById(args.styleId) !== null,
    look:
      marked && after
        ? {
            boxShadow: getComputedStyle(marked).boxShadow,
            afterContent: after.content,
            afterBackground: after.backgroundImage,
          }
        : null,
  };
}

/** Pixels not pure white, of them near black, and the non-white ones in each half. */
function readInk(selector: string): Ink {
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

function readText(selector: string): string {
  return (document.querySelector<HTMLElement>(selector)?.innerText ?? "").trim();
}

// Exit explicitly: nothing the script started may keep it running once main() is over.
process.exit(
  await main().catch((error: unknown) => {
    console.error(error);
    return 1;
  }),
);
