// Real-browser check for images (T10.3 in docs/TASKS.md; docs/specs/09-image-fallback.md §10): the
// built extension in a hidden browser, on the tests' fake page, which this script serves as
// https://skribbl.io/. What the unit tests can't do happens for real here: files dropped from the
// computer, Ctrl+V, clicks, the browser's decoder and canvas, the note's place on a page, and the
// popup's slider moved with the keyboard.
//
// Nothing leaves the computer. Every other request of the page is blocked, and the extension is built
// to ask a stand-in for our API, run by this script, that has no drawing for any word. The build goes
// into the output folder, so the ones in .output/ stay as they are. A hidden Chrome or Edge has a
// clipboard of its own (seen on Windows, 2026-12-24), so the computer's isn't touched.
//
//   pnpm --filter extension e2e:images        (E2E_CHANNEL=msedge for Edge)
//
// It takes about 20 seconds. Output goes to e2e/out/images/<browser>/ (gitignored): the build, the
// dropped files, screenshots and results.json. Exit code 1 if a check fails.
import type { Point, Settings, Status } from "@autosketch/shared";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page, type Worker } from "playwright";
import { build as bundle } from "vite";
import { build as buildExtension } from "wxt";
// The package's index re-exports without file extensions, which Node can't load.
import { DEFAULT_SETTINGS } from "../../../packages/shared/src/settings.ts";
import { drawShape, SHAPES } from "../../../packages/shared/test/shapes.ts";
import { LOBBY_SELECTORS, SELECTORS } from "../src/skribbl/selectors.ts";
import type { FakePage } from "./fake-page.ts";
import { bmp, gif, whitePng } from "./image-files.ts";
import {
  CHANNEL,
  closeWelcomeTab,
  installProbe,
  readProbe,
  readSettings,
  readStatus,
  serviceWorker,
  sleep,
  step,
  writeSettings,
} from "./live-lib.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** Emptied at the start of each run. */
const OUT = join(ROOT, "e2e/out/images", CHANNEL);
const TEST_IMAGES = join(ROOT, "../../packages/shared/test/images");
const SITE = "https://skribbl.io/";
const SETTINGS: Settings = { ...DEFAULT_SETTINGS, enabled: true };
const NOTE = "#autosketch-image-note";
/** Spec 09 §2: no text of the note may be wider, or it could cover a long word. */
const NOTE_MAX_WIDTH = 260;
/** Canvas pixels: how far apart the lines of one picture may be when it comes in two formats. */
const SAME_LINES = 12;
/** The picture that is dropped in every format, and the most strokes it may take (spec 09 §10). */
const STAR = SHAPES.star;
const STAR_MAX_STROKES = 8;

/** Roughly skribbl.io's layout (spec 02 §3, §6a), written for this page. */
const LAYOUT = `
  body { margin: 0; background: #2f6fd6; font: 700 16px/1.2 Nunito, system-ui, sans-serif; }
  #game-wrapper { width: 900px; margin: 16px auto; display: grid; gap: 8px;
    grid: "bar bar" 48px "canvas chat" 450px "toolbar toolbar" 48px / 600px 1fr; }
  #game-bar { grid-area: bar; position: relative; background: #fff; border-radius: 4px; }
  #game-clock { position: absolute; left: 12px; top: 14px; }
  #game-word { text-align: center; padding-top: 6px; }
  #game-canvas { grid-area: canvas; }
  #game-canvas canvas { display: block; width: 100%; height: 100%; border-radius: 4px; }
  #game-chat { grid-area: chat; background: #fff; border-radius: 4px; padding: 8px; }
  #game-chat input { width: 100%; box-sizing: border-box; }
  #game-toolbar { grid-area: toolbar; display: flex; gap: 12px; }
  #game-toolbar > div { display: flex; }
  .toolbar-hidden #game-toolbar { visibility: hidden; }
  .color, .size, .tool { width: 24px; height: 24px; background: #fff; border: 1px solid #ccc; }
`;

type Note = { first: string; buttons: string[]; width: number; inBar: boolean; outlined: boolean };
/** What is on the canvas, and what happened on the page since the turn started. */
type Look = { lines: Point[][]; clears: number; droppedMoves: number; errors: string[] };
type Carried = { files?: string[]; items?: { mimeType: string; data: string }[] };
type DragStep = "dragEnter" | "dragOver" | "drop" | "dragCancel";

const checks: { check: string; ok: boolean; seen?: unknown }[] = [];
function expect(check: string, ok: boolean, seen?: unknown): void {
  checks.push({ check, ok, seen });
  if (!ok) step(`NOT as expected: ${check}: ${JSON.stringify(seen)}`);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, "files"), { recursive: true });
const api = await startApi();
const profile = await mkdtemp(join(tmpdir(), "autosketch-images-"));
let context: BrowserContext | null = null;
try {
  process.env.WXT_API_BASE = api.base;
  const [script] = await Promise.all([
    bundlePage(),
    buildExtension({ root: ROOT, outDir: join(OUT, "build"), browser: "chrome" }),
  ]);
  step("built the extension and the page");
  context = await chromium.launchPersistentContext(profile, {
    channel: CHANNEL,
    headless: true,
    viewport: { width: 1000, height: 640 },
    permissions: ["clipboard-read", "clipboard-write"],
    args: ["--enable-unsafe-extension-debugging"],
    ignoreDefaultArgs: ["--disable-extensions"],
  });
  const blocked = await servePage(context, script, api.base);
  const browserCdp = await context.browser()!.newBrowserCDPSession();
  const { id } = (await browserCdp.send("Extensions.loadUnpacked", {
    path: join(OUT, "build/chrome-mv3"),
  })) as { id: string };
  const worker = await serviceWorker(context, id);
  await closeWelcomeTab(context, id);
  await worker.evaluate(writeSettings, SETTINGS);
  await worker.evaluate(installProbe);
  step(`${CHANNEL} ${context.browser()!.version()} loaded the extension; the switch is ON`);

  await checkImages(context, worker, id);

  // Privacy (spec 09 §8): the whole time, only words went out, and only to our API, besides asking it
  // which data it has (spec 01). No word of this test has a dot, so a file's name isn't taken for one.
  const probe = await worker.evaluate(readProbe);
  const messages = [...new Set(probe?.messages.map(({ type }) => type))].sort();
  expect(
    "the background got only GET_DRAWING and STATUS, and the popup's GET_STATUS",
    messages.join() === "GET_DRAWING,GET_STATUS,STATUS",
    messages,
  );
  const strange = api.asked.filter(
    ({ method, path, bodyBytes }) =>
      method !== "GET" ||
      bodyBytes > 0 ||
      !/^\/api\/(health|v1\/drawing\?word=[a-z%0-9]+&all=1&scene=1)$/.test(path),
  );
  expect(
    "our API was asked for words and nothing else",
    strange.length === 0 && api.asked.length > 0,
    strange,
  );
  expect("the page asked nobody else for anything", blocked.length === 0, blocked);
} catch (error) {
  expect("the run finished", false, String(error));
} finally {
  await context?.close();
  api.close();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  await writeFile(join(OUT, "results.json"), JSON.stringify(checks, null, 2));
}
const failed = checks.filter(({ ok }) => !ok).length;
step(
  `${checks.length - failed} of ${checks.length} checks as expected; see e2e/out/images/${CHANNEL}/`,
);
process.exitCode = failed === 0 ? 0 : 1;

async function checkImages(context: BrowserContext, worker: Worker, id: string): Promise<void> {
  const problems: string[] = [];
  async function newPage(): Promise<Page> {
    const page = await context.newPage();
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(String(error)));
    return page;
  }
  const page = await newPage();
  await page.goto(SITE);
  const png = await readFile(join(TEST_IMAGES, "star.png"));
  const files = await writeFiles(png, await page.evaluate(encodeInPage, png.toString("base64")));
  const cdp = await context.newCDPSession(page);
  const box = (await page.locator(SELECTORS.canvas).boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  // ---- What the user does.

  async function drag(steps: DragStep[], carried: Carried, at = center): Promise<void> {
    const data = { items: carried.items ?? [], files: carried.files ?? [], dragOperationsMask: 1 };
    for (const type of steps) await cdp.send("Input.dispatchDragEvent", { type, ...at, data });
  }
  /** The kinds of status that the extension has reported so far, and how many of them were there when
   * the last image was given. */
  const reported = async () =>
    (await worker.evaluate(readProbe))?.messages.flatMap(({ status }) => status ?? []) ?? [];
  let reportedBefore = 0;
  async function drop(name: string, at = center): Promise<void> {
    reportedBefore = (await reported()).length;
    await drag(["dragEnter", "dragOver", "drop"], { files: [files(name)] }, at);
  }
  /** A line across the canvas with the mouse. */
  async function draw(): Promise<void> {
    await page.mouse.move(center.x - 80, center.y + 60);
    await page.mouse.down();
    await page.mouse.move(center.x + 80, center.y + 60, { steps: 8 });
    await page.mouse.up();
  }
  async function press(label: "Yes" | "No"): Promise<void> {
    const button = (await page.locator(`${NOTE} button`, { hasText: label }).boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  }
  /** Puts these on the hidden browser's clipboard, then pastes them with the keyboard. */
  async function paste(kinds: string[]): Promise<void> {
    await page.evaluate(copyInPage, { png: png.toString("base64"), kinds });
    reportedBefore = (await reported()).length;
    await page.keyboard.press("Control+V");
  }

  // ---- What there is to see.

  const readTheNote = () =>
    page.evaluate(readNote, { note: NOTE, bar: SELECTORS.gameBar, canvas: SELECTORS.canvas });
  const look = () => page.evaluate(readCanvas);
  const seen = () => page.evaluate(takeSeen);
  const shot = (name: string) => page.screenshot({ path: join(OUT, `${name}.png`) });
  const widths = new Map<string, number>();
  const outside: string[] = [];
  /** Waits until the note's first line is this. */
  async function says(first: string): Promise<Note> {
    for (const deadline = Date.now() + 10_000; ; await sleep(20)) {
      const note = await readTheNote();
      if (note?.first === first) {
        widths.set(first, note.width);
        if (!note.inBar) outside.push(first);
        return note;
      }
      if (Date.now() > deadline) {
        throw new Error(`the note never said "${first}", but ${JSON.stringify(note)}`);
      }
    }
  }
  async function status(kind: Status["kind"]): Promise<void> {
    for (const deadline = Date.now() + 40_000; ; await sleep(30)) {
      const now = await worker.evaluate(readStatus);
      if (now?.kind === kind) return;
      if (Date.now() > deadline) throw new Error(`no "${kind}", but ${JSON.stringify(now)}`);
    }
  }
  /** Waits until the image that was just given is drawn. A small one takes less time than a look at the
   * status, so this goes by what was reported. */
  async function drawn(): Promise<Look> {
    for (const deadline = Date.now() + 40_000; ; await sleep(30)) {
      const since = (await reported()).slice(reportedBefore);
      if (since.includes("drawing") && since.at(-1) === "done") return look();
      if (Date.now() > deadline) throw new Error(`never drawn, but ${JSON.stringify(since)}`);
    }
  }
  /** Your turn, with a word that has no drawing, on a blank canvas. */
  async function newTurn(word: string): Promise<void> {
    await page.evaluate(endTurn);
    while ((await readTheNote()) !== null) await sleep(20);
    await page.evaluate(startTurn, word);
    await says("No drawing for this word");
    await seen();
  }

  // ---- Every format, each in a turn of its own.

  let star: Point[][] = [];
  const speeds: Record<string, number> = {};
  for (const name of ["star.png", "star.jpg", "star.webp", "star.gif", "star.bmp", "star.svg"]) {
    await newTurn(name.replace(".", " "));
    if (name === "star.png") {
      await shot("1-offer");
      await drag(["dragEnter", "dragOver"], { files: [files(name)] });
      const held = await says("Drop the image here");
      expect("held over the page: the canvas is outlined", held.outlined, held);
      await shot("2-held");
    }
    await drop(name);
    const { lines, clears, droppedMoves, errors } = await drawn();
    if (name === "star.png") {
      star = lines;
      await shot("3-drawn");
    }
    const events = await seen();
    const dropped = events.find(({ type }) => type === "drop");
    speeds[name] = Math.round((await page.evaluate(firstInkAt)) - (dropped?.at ?? NaN));
    const apart = Math.max(farthest(lines, star), farthest(star, lines));
    const points = lines.flat();
    const height = Math.max(...points.map(({ y }) => y)) - Math.min(...points.map(({ y }) => y));
    const summary = { strokes: lines.length, points: points.length, height, apart, droppedMoves };
    expect(
      `${name}: dropped, taken from the browser, and drawn as the star`,
      dropped?.taken === true &&
        lines.length >= 1 &&
        lines.length <= STAR_MAX_STROKES &&
        Math.abs(height - 0.88 * 600) <= 4 &&
        apart <= SAME_LINES &&
        clears === 0 &&
        droppedMoves === 0 &&
        errors.length === 0,
      { ...summary, clears, errors, dropped },
    );
    const { outlined } = await says("Drop or paste another image");
    expect(`${name}: the outline is gone`, !outlined);
  }
  step(`every format drawn; from the drop to the first dot: ${JSON.stringify(speeds)} ms`);

  // ---- Over AutoSketch's drawing: no question. Beside the canvas counts as well.

  await drop("ring.png", { x: 40, y: 600 });
  const ring = await drawn();
  expect(
    "over AutoSketch's drawing: cleared once, then the new one alone",
    ring.clears === 1 && farthest(ring.lines, star) > 60,
    { clears: ring.clears, apart: farthest(ring.lines, star) },
  );

  // ---- Over your own: the question.

  await newTurn("question");
  await draw();
  const mine = await look();
  expect("the user's own line is on the canvas", mine.lines.length === 1, mine.lines.length);
  await page.focus(LOBBY_SELECTORS.chatInput);
  await drop("star.png");
  const asking = await says("Replace your drawing?");
  await shot("4-question");
  expect("the question has its two buttons", asking.buttons.join() === "Yes,No", asking.buttons);
  await sleep(500);
  const waiting = await look();
  expect("nothing is touched before the answer", same(waiting, mine), waiting);
  await press("No");
  await says("No drawing for this word");
  expect("No: the canvas stays", same(await look(), mine));
  const focus = await page.evaluate(() => document.activeElement?.tagName);
  expect("a click on the button leaves the cursor in the chat box", focus === "INPUT", focus);
  await drop("star.png");
  await says("Replace your drawing?");
  await press("Yes");
  const yes = await drawn();
  expect(
    "Yes: cleared once, then the star alone",
    yes.clears === 1 && farthest(yes.lines, star) <= SAME_LINES,
    { clears: yes.clears },
  );
  await draw();
  await drop("ring.png");
  await says("Replace your drawing?");
  await page.locator(`${NOTE} button`).first().focus();
  await page.keyboard.press("Enter");
  expect("Yes with the keyboard counts too", (await drawn()).clears === 2);

  // ---- Your own press in the middle of a drawing.

  await newTurn("stop");
  await drop("star.png");
  await status("drawing");
  await draw();
  await status("aborted");
  const stopped = await look();
  await sleep(500);
  expect("your press stops the drawing", same(await look(), stopped) && stopped.lines.length > 1);

  // ---- Pasted.

  await newTurn("paste");
  const chat = page.locator(LOBBY_SELECTORS.chatInput);
  /** What is in the chat box, how many pastes it heard of, and whether the cursor is in it. */
  const chatBox = () =>
    chat.evaluate((box: HTMLInputElement) => [
      box.value,
      Number(box.dataset.heard),
      document.activeElement === box,
    ]);
  await chat.evaluate((box: HTMLInputElement) => {
    box.dataset.heard = "0";
    box.addEventListener("paste", () => (box.dataset.heard = `${Number(box.dataset.heard) + 1}`));
  });
  await chat.focus();
  await paste(["image/png", "text/plain"]);
  await sleep(300);
  const [inChat, boxAfter] = [await seen(), await chatBox()];
  expect(
    "text and an image, with the cursor in the chat box: the text is in it, the image is nobody's",
    inChat.length === 1 && !inChat[0]!.taken && boxAfter.join() === "hello,1,true",
    { inChat, chat: boxAfter },
  );
  await page.evaluate(focusFieldInShadowRoot);
  await paste(["image/png", "text/plain"]);
  const inShadow = await seen();
  expect(
    "the same in a text field in a shadow root",
    inShadow.length === 1 && !inShadow[0]!.taken,
    inShadow,
  );
  await page.evaluate(() => document.activeElement?.remove());
  await paste(["text/plain"]);
  expect(
    "a paste without an image is left alone",
    (await seen()).every(({ taken }) => !taken),
  );
  await says("No drawing for this word");

  // What a screenshot puts on the clipboard, and what "Copy image" does.
  for (const [kinds, clears] of [
    [["image/png"], 0],
    [["image/png", "text/html"], 1],
  ] as const) {
    await chat.focus();
    await paste([...kinds]);
    const pasted = await drawn();
    const [events, box] = [await seen(), await chatBox()];
    expect(
      `${kinds.join(" and ")}, with the cursor in the chat box: drawn, and the box gets nothing`,
      farthest(pasted.lines, star) <= SAME_LINES &&
        pasted.clears === clears &&
        events.length === 1 &&
        events[0]!.taken &&
        box.join() === "hello,1,true",
      { strokes: pasted.lines.length, clears: pasted.clears, events, chat: box },
    );
  }
  await chat.blur();
  await paste(["image/png", "text/plain", "text/html"]);
  const pasted = await drawn();
  expect(
    "with the cursor elsewhere, an image is drawn though text comes with it",
    farthest(pasted.lines, star) <= SAME_LINES && (await seen()).some(({ taken }) => taken),
    { strokes: pasted.lines.length, apart: farthest(pasted.lines, star) },
  );

  // ---- The popup: what it offers, and the slider, moved with the keyboard.

  await newTurn("detail");
  const popup = await newPage();
  await popup.setViewportSize({ width: 360, height: 640 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  const offer = await popup.locator("#status").filter({ hasNotText: "…" }).textContent();
  const on = await popup.getByRole("switch").getAttribute("aria-checked");
  expect(
    "the popup is ON and offers it too",
    on === "true" &&
      offer ===
        "No drawing for 'detail'. Drop or paste an image on the skribbl.io page to draw it, or draw it yourself.",
    { on, offer },
  );
  // Without "disabled", the switch is still on its way from OFF.
  await popup.screenshot({ path: join(OUT, "5-popup.png"), animations: "disabled" });
  const storedDetail = async () => (await worker.evaluate(readSettings))?.imageDetail;
  for (const [key, level, strokes] of [
    ["ArrowLeft", "low", 1],
    ["End", "high", 3],
    ["ArrowLeft", "medium", 2],
  ] as const) {
    await popup.bringToFront();
    await popup.focus("#image-detail");
    await popup.keyboard.press(key);
    const name = await popup.textContent("#image-detail-name");
    const deadline = Date.now() + 2_000;
    while ((await storedDetail()) !== level && Date.now() < deadline) await sleep(20);
    await page.bringToFront();
    await drop("levels.svg");
    const { lines } = await drawn();
    const stored = await storedDetail();
    expect(
      `the slider at ${level}, by ${key}: stored, and the next image has ${strokes} line(s)`,
      name === level && stored === level && lines.length === strokes,
      { name, stored, strokes: lines.length },
    );
  }
  await popup.close();

  // ---- What can't be drawn, and the note's other texts.

  await newTurn("refused");
  for (const [name, text] of [
    ["notes.txt", "Can't read that as an image"],
    ["broken.png", "Can't read that as an image"],
    ["over-20-mb.png", "That image is too big"],
    ["over-50-megapixels.png", "That image is too big"],
    ["empty.png", "Found no lines in that image"],
  ] as const) {
    await drop(name);
    await says(text);
    expect(`${name}: "${text}"`, (await look()).lines.length === 0);
  }
  const uri = { mimeType: "text/uri-list", data: "https://example.com/cat.jpg" };
  await drag(["dragEnter", "dragOver"], { items: [uri] });
  await says("Drop the image here");
  await drag(["drop"], { items: [uri] });
  await says("Only a link came with it");
  await seen();
  await drag(["dragEnter", "dragOver", "dragCancel"], {
    items: [{ mimeType: "text/plain", data: "hi" }],
  });
  const text = await seen();
  expect(
    "a drag of text is left alone",
    text.length > 0 && text.every(({ taken }) => !taken),
    text,
  );
  await page.evaluate(() => {
    document.querySelector("#game-clock .text")!.textContent = "0";
  });
  await drop("star.png");
  await says("Not enough time");
  await draw();
  await page.evaluate(() => {
    document.querySelector("#game-clock .text")!.textContent = "60";
    document.querySelector(".toolbar-group-actions")!.remove();
  });
  await drop("star.png");
  await says("Clear the canvas first");

  // ---- OFF.

  await worker.evaluate(writeSettings, { ...SETTINGS, enabled: false });
  await status("off");
  await seen();
  await drag(["dragEnter", "dragOver", "dragCancel"], { files: [files("star.png")] });
  await paste(["image/png"]);
  await sleep(100);
  const off = await seen();
  expect(
    "OFF: no note, and nothing is taken",
    (await readTheNote()) === null && off.length >= 2 && off.every(({ taken }) => !taken),
    off,
  );

  // ---- The page.

  const wide = [...widths].filter(([, width]) => width > NOTE_MAX_WIDTH);
  expect(
    `the note is never wider than ${NOTE_MAX_WIDTH} px`,
    wide.length === 0,
    Object.fromEntries(widths),
  );
  expect("the note is always inside the game's bar", outside.length === 0, outside);
  expect("no errors in the page's console", problems.length === 0, problems);
}

/** Answers like our API when it has no drawing for a word, and keeps what it was asked. */
async function startApi() {
  const asked: { method: string; path: string; bodyBytes: number }[] = [];
  const server = createServer((request, response) => {
    let bodyBytes = 0;
    request.on("data", (chunk: Buffer) => (bodyBytes += chunk.length));
    request.on("end", () => {
      asked.push({ method: request.method ?? "", path: request.url ?? "", bodyBytes });
      const word = new URL(request.url ?? "/", SITE).searchParams.get("word");
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ matched: false, word, reason: "no-category" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { asked, base: `http://127.0.0.1:${port}`, close: () => server.close() };
}

/** The fake game with all it needs, as one script. */
async function bundlePage(): Promise<string> {
  const built = await bundle({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: { entry: join(ROOT, "e2e/fake-page.ts"), formats: ["iife"], name: "fakePage" },
    },
  });
  const [result] = Array.isArray(built) ? built : [built];
  if (result === undefined || !("output" in result)) throw new Error("the page wasn't built");
  return result.output[0].code;
}

/**
 * Serves the page as skribbl.io, and lets the extension's background ask our API's stand-in. Blocks
 * everything else, and returns the list of it.
 */
async function servePage(
  context: BrowserContext,
  script: string,
  apiBase: string,
): Promise<string[]> {
  const blocked: string[] = [];
  const body =
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Fake</title>` +
    `<style>${LAYOUT}</style><body><script src="fake.js"></script></body></html>`;
  await context.route(/^https?:/, (route) => {
    const url = route.request().url();
    if (url === SITE) return route.fulfill({ contentType: "text/html", body });
    if (url === `${SITE}fake.js`) {
      return route.fulfill({ contentType: "text/javascript", body: script });
    }
    if (route.request().serviceWorker() !== null && url.startsWith(`${apiBase}/`)) {
      return route.continue();
    }
    blocked.push(url);
    return route.abort();
  });
  return blocked;
}

/** Writes our star in every format, and what can't be drawn. Returns where each file is. */
async function writeFiles(png: Buffer, encoded: Record<"jpeg" | "webp", string>) {
  const pixels = drawShape(STAR);
  // The star of packages/shared/test/shapes.ts, as an SVG.
  const corners = Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 === 0 ? 0.4 : 0.17;
    const turn = (i * Math.PI) / 5 - Math.PI / 2;
    return `${0.5 + radius * Math.cos(turn)},${0.5 + radius * Math.sin(turn)}`;
  });
  const files: Record<string, Buffer> = {
    "star.png": png,
    "star.jpg": Buffer.from(encoded.jpeg, "base64"),
    "star.webp": Buffer.from(encoded.webp, "base64"),
    "star.gif": gif(pixels),
    "star.bmp": bmp(pixels),
    "star.svg": Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><polygon points="${corners.join(" ")}" fill="#e53935"/></svg>`,
    ),
    // A long black line and two short grey ones, 7.5% and 4.4% of the side: low draws one of them,
    // medium two and high all three (spec 09 §4).
    "levels.svg": Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" stroke-width="10"><path d="M100 250H800" stroke="#000"/><path d="M100 500h75M100 750h44" stroke="#c8c8c8"/></svg>`,
    ),
    "ring.png": await readFile(join(TEST_IMAGES, "ring.png")),
    "empty.png": await readFile(join(TEST_IMAGES, "empty.png")),
    "notes.txt": Buffer.from("not an image"),
    "broken.png": Buffer.concat([png.subarray(0, 8), Buffer.from("nothing of an image")]),
    "over-20-mb.png": Buffer.concat([png, Buffer.alloc(20 * 1024 * 1024)]),
    "over-50-megapixels.png": whitePng(7_100, 7_100),
  };
  for (const [name, bytes] of Object.entries(files)) {
    await writeFile(join(OUT, "files", name), bytes);
  }
  return (name: string): string => {
    if (!(name in files)) throw new Error(`no test file ${name}`);
    return join(OUT, "files", name);
  };
}

/** How far the farthest point of `lines` is from `others`, in canvas pixels. */
function farthest(lines: Point[][], others: Point[][]): number {
  const toSegment = (p: Point, a: Point, b: Point) => {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  };
  const distances = lines.flat().map((point) => {
    let nearest = Infinity;
    for (const line of others) {
      line.forEach((b, i) => {
        nearest = Math.min(nearest, toSegment(point, line[Math.max(0, i - 1)] ?? b, b));
      });
    }
    return nearest;
  });
  return Math.round(Math.max(...distances));
}

function same(a: Look, b: Look): boolean {
  return JSON.stringify(a.lines) === JSON.stringify(b.lines) && a.clears === b.clears;
}

// ---- Page functions: run in the browser, so self-contained (as in live-lib.ts). ----

function endTurn(): void {
  (globalThis as unknown as FakePage).game.endTurn();
}

function startTurn(word: string): void {
  const page = globalThis as unknown as FakePage;
  page.turnStartedAt = performance.now();
  page.game.startMyTurn(word, 80);
}

function readCanvas(): Look {
  const { game, turnStartedAt } = globalThis as unknown as FakePage;
  const strokes = new Map<number, Point[]>();
  for (const { stroke, from, to } of game.getInk()) {
    const points = strokes.get(stroke);
    if (points === undefined) strokes.set(stroke, [from]);
    else points.push(to);
  }
  const thisTurn = ({ time }: { time: number }) => time >= turnStartedAt;
  return {
    lines: [...strokes.values()],
    clears: game.getClears().filter(thisTurn).length,
    droppedMoves: game.getDroppedMoves().filter(thisTurn).length,
    errors: game.getErrors().map(String),
  };
}

/** When the first dot of what is on the canvas was drawn. */
function firstInkAt(): number {
  return (globalThis as unknown as FakePage).game.getInk()[0]?.time ?? NaN;
}

/** The drags and pastes that the page saw since the last call. */
function takeSeen(): FakePage["seen"] {
  return (globalThis as unknown as FakePage).seen.splice(0);
}

function readNote(selectors: { note: string; bar: string; canvas: string }): Note | null {
  const host = document.querySelector(selectors.note);
  const box = host?.shadowRoot?.querySelector(".note")?.getBoundingClientRect();
  const bar = document.querySelector(selectors.bar)?.getBoundingClientRect();
  if (!host?.shadowRoot || !box || !bar) return null;
  const canvas = document.querySelector(selectors.canvas);
  return {
    first: host.shadowRoot.querySelector("b")?.textContent ?? "",
    buttons: [...host.shadowRoot.querySelectorAll("button")].map((b) => b.textContent ?? ""),
    width: Math.ceil(box.width),
    inBar: box.top >= bar.top && box.bottom <= bar.bottom && box.right <= bar.right,
    outlined: canvas !== null && getComputedStyle(canvas).outlineStyle === "solid",
  };
}

/** A text field as other extensions put them into a page. */
function focusFieldInShadowRoot(): void {
  const host = document.createElement("div");
  document.body.append(host);
  const field = document.createElement("input");
  host.attachShadow({ mode: "open" }).append(field);
  field.focus();
}

/** The PNG in the other formats that the browser can write, as base64. */
async function encodeInPage(png: string): Promise<Record<"jpeg" | "webp", string>> {
  const bitmap = await createImageBitmap(
    await (await fetch(`data:image/png;base64,${png}`)).blob(),
  );
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  const encode = async (type: string) => {
    const blob = await canvas.convertToBlob({ type });
    if (blob.type !== type) throw new Error(`the browser can't write ${type}`);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  };
  return { jpeg: await encode("image/jpeg"), webp: await encode("image/webp") };
}

async function copyInPage({ png, kinds }: { png: string; kinds: string[] }): Promise<void> {
  const image = await (await fetch(`data:image/png;base64,${png}`)).blob();
  const all: Record<string, Blob> = {
    "image/png": image,
    "text/plain": new Blob(["hello"], { type: "text/plain" }),
    "text/html": new Blob(['<img src="https://example.com/cat.png">'], { type: "text/html" }),
  };
  await navigator.clipboard.write([
    new ClipboardItem(Object.fromEntries(kinds.map((kind) => [kind, all[kind]!]))),
  ]);
}
