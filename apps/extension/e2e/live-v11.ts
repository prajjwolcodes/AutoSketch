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
// It runs on Node's built-in type stripping; what it shares with the other live checks, and the note
// on functions sent to the browser, are in live-lib.ts.
import type { Settings, Status } from "@autosketch/shared";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { BrowserContext, Page, Worker } from "playwright";
// The package's index re-exports without file extensions, which Node can't load.
import { DEFAULT_SETTINGS } from "../../../packages/shared/src/settings.ts";
import { COMBINATION_JOINER, SELECTORS, WORD_MODES } from "../src/skribbl/selectors.ts";
import {
  CHANNEL,
  classify,
  countMessages,
  exactText,
  guess,
  guessVariants,
  installProbe,
  openBrowsers,
  openPlayer,
  playOthersTurn,
  pollStatus,
  readApiBase,
  readInk,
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
  type Ink,
  type Kind,
  type Player,
  type PlayerName,
} from "./live-lib.ts";

const OUT_NAME = process.env.E2E_OUT ?? "v11";
if (!/^[\w-]+$/.test(OUT_NAME)) throw new Error(`E2E_OUT must be a plain folder name: ${OUT_NAME}`);
/** Emptied at the start of each run, so no shot from an earlier run is left in it. */
const OUT_DIR = fileURLToPath(new URL(`./out/${OUT_NAME}/`, import.meta.url));
/** 10 entries, the game's minimum (spec 02 §9). Checked against the API before the games start. */
const WORDS: Record<Kind, readonly string[]> = {
  icons: ["lock", "cable car", "rocking chair", "steering wheel"],
  quickdraw: ["cat", "bicycle", "tree"],
  none: ["Wales", "invincible", "detergent"],
};
const ALL_WORDS = Object.values(WORDS).flat();
/** B's turns in game 1 that the script wants, besides the OFF choice. */
const GAME1_KINDS: readonly Kind[] = ["icons", "quickdraw", "none"];
/** Game 1: 5 rounds is one turn of slack for B. */
const GAME1_ROUNDS = "5";
/** Game 2's draw time: a turn whose guess isn't accepted runs out this soon. */
const GAME2_DRAW_TIME = "60";
/** Simple drawings, as in v1.1; live-m11.ts has the rich ones. */
const B_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  enabled: true,
  drawingStyle: "simple",
  speed: "fast",
};
/** How long an OFF choice is watched for marks or messages: well past an ON choice's answer. */
const OFF_WATCH_MS = 3_000;
/** How long a Combination choice is watched for marks or messages before B picks. */
const COMBINATION_WATCH_MS = 1_500;
/** Green of the marks (spec 05 §3, spec 07 §4), as computed styles write it. */
const MARK_GREEN = "34, 197, 94";

type ChoiceWord = { text: string; visible: boolean; mark: string | null };
type ChoiceState = {
  words: ChoiceWord[];
  style: boolean;
  look: { boxShadow: string; afterContent: string; afterBackground: string } | null;
};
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
  copied: string | null;
  afterClear: { shown: boolean; count: string };
  iconCredits: string;
  licencesHref: string | null;
  shot: string;
};

let phase = "setup";
async function main(): Promise<number> {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const markAttribute = await wordChoiceConstant("MARK_ATTRIBUTE");
  const styleId = await wordChoiceConstant("STYLE_ID");
  const apiBase = await readApiBase();
  const health = (await (await fetch(`${apiBase}/api/health`)).json()) as Record<string, unknown>;
  step(`API ${apiBase}: ${JSON.stringify(health)}`);
  const listKinds = await classify(apiBase, ALL_WORDS);
  const wordsAsPlanned = Object.entries(WORDS).every(([kind, words]) =>
    words.every((word) => listKinds.get(word) === kind),
  );
  step(`custom words "${ALL_WORDS.join(", ")}": as planned on the API: ${wordsAsPlanned}`);
  if (!wordsAsPlanned) throw new Error(`the API classifies the words otherwise: ${[...listKinds]}`);

  const errors: ConsoleError[] = [];
  const currentPhase = () => phase;
  const browsers = await openBrowsers(B_SETTINGS, errors, currentPhase);
  const { contextA, contextB, extensionId, worker } = browsers;
  try {
    // ---- Game 1: Normal mode.
    phase = "game 1";
    let a = await openPlayer(contextA, "A", errors, currentPhase);
    let b = await openPlayer(contextB, "B", errors, currentPhase);
    await setUpRoom(a, b, ALL_WORDS, {
      mode: WORD_MODES.normal,
      rounds: GAME1_ROUNDS,
      drawTime: null,
    });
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
    a = await openPlayer(contextA, "A", errors, currentPhase);
    b = await openPlayer(contextB, "B", errors, currentPhase);
    await setUpRoom(a, b, ALL_WORDS, {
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
      missedCopy: missed1.copyNote === "Copied" && missed1.copied === missedText,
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
    await browsers.close();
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

// ---- Setup and waiting.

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
    let copied: string | null = null;
    let afterClear = { shown, count };
    if (tryButtons && shown) {
      // The copy stays in the page. The real clipboard belongs to whoever is at the computer, and
      // reading it back makes Chrome ask a question that waits as long as the window isn't in front.
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (text) => {
          document.documentElement.dataset.copied = text;
        };
      });
      await page.locator("#missed-copy").click();
      await sleep(300);
      copyNote = (await page.locator("#missed-note").textContent()) ?? "";
      copied = await page.evaluate(() => document.documentElement.dataset.copied ?? null);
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
      copied,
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

// Exit explicitly: nothing the script started may keep it running once main() is over.
process.exit(
  await main().catch((error: unknown) => {
    console.error(error);
    return 1;
  }),
);
