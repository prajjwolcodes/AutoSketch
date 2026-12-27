// Takes the pictures for the store listing and the README (apps/extension/store/listing.md): two players
// on the real skribbl.io in a private room, A who guesses in a plain browser, and B with the built
// extension. B's window is 1280×800, the Chrome Web Store's size, and its ad frames are hidden, so no
// third-party ad is in a picture.
//
//   E2E_PLAYER_NAME=Prajjwol pnpm --filter extension store-shots
//
// The players are then called "Prajjwol A" and "Prajjwol B". It needs the network, opens two browser
// windows, takes a few minutes, and draws with the API that the build points at (production, unless
// WXT_API_BASE is set). Output goes to e2e/out/store/ (gitignored): pick from it and copy to store/.
// - choose-<n>.png: B chooses a word; those that AutoSketch can draw are outlined in green;
// - drawing-<word>-<percent>.png: B's page part-way through the scene;
// - popup-<word>.png: B's page with the finished scene, and the popup laid over it where it opens;
// - image-<word>.png: a word without a drawing, after an image of ours was dropped on the page;
// - welcome.png: the welcome page, scaled to fit 800 px high.
import type { Settings } from "@autosketch/shared";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { BrowserContext, Page } from "playwright";
import { DEFAULT_SETTINGS } from "../../../packages/shared/src/settings.ts";
import { LOBBY_SELECTORS, SELECTORS } from "../src/skribbl/selectors.ts";
import {
  exactText,
  guess,
  NAMES,
  openBrowsers,
  openPlayer,
  playOthersTurn,
  pollStatus,
  pressInPage,
  readStatus,
  setUpRoom,
  sleep,
  step,
  waitForTurn,
  waitForWordChoice,
  writeSettings,
  type ConsoleError,
  type Player,
} from "./live-lib.ts";

const OUT_DIR = fileURLToPath(new URL("./out/store/", import.meta.url));
const SIZE = { width: 1280, height: 800 };
/** Words with a scene that shows well, the best first. */
const SCENES = ["house", "fish", "cat", "sun", "boat"];
/** Has no drawing. The image that is dropped for it is ours, below. */
const IMAGE_WORD = "detergent";
const WORDS = [...SCENES, "tree", "Wales", "invincible", "democracy", IMAGE_WORD];
/** Slow enough to be caught part-way. */
const SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  enabled: true,
  speed: "natural",
  startDelayMs: [1_000, 1_000],
};
const PART_WAY = [0.4, 0.6, 0.8];

const BOTTLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 480" width="400" height="480">
<rect width="400" height="480" fill="#fff"/>
<rect x="150" y="30" width="80" height="60" rx="8" fill="#1f5fbf"/>
<path d="M140 95h100v35c70 20 90 60 90 120v170q0 30-30 30H110q-30 0-30-30V230c0-50 20-85 60-100z" fill="#f5a21b"/>
<path d="M262 185c30 12 38 40 38 75v60q-30 4-38-20z" fill="#fff"/>
<circle cx="170" cy="320" r="62" fill="#fff"/>
<circle cx="155" cy="335" r="24" fill="#59b7ef"/><circle cx="192" cy="300" r="15" fill="#59b7ef"/>
<circle cx="45" cy="120" r="24" fill="#59b7ef"/><circle cx="350" cy="90" r="30" fill="#59b7ef"/>
<circle cx="300" cy="40" r="14" fill="#59b7ef"/></svg>`;

async function main(): Promise<void> {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(`${OUT_DIR}bottle.svg`, BOTTLE);
  const errors: ConsoleError[] = [];
  const browsers = await openBrowsers(SETTINGS, errors, () => "store");
  const { contextA, contextB, extensionId, worker } = browsers;
  try {
    await shootWelcome(contextB, extensionId);
    const a = await openPlayer(contextA, "A", errors, () => "store");
    const b = await openPlayer(contextB, "B", errors, () => "store");
    await b.page.setViewportSize(SIZE);
    step(`the players: ${NAMES.A}, ${NAMES.B}`);
    await setUpRoom(a, b, WORDS, { mode: "0", rounds: "10", drawTime: "80" });

    const left = [...SCENES];
    let [scenes, imageDone, chosen] = [0, false, 0];
    while (scenes < 3 || !imageDone) {
      if ((await waitForWordChoice([a, b], 120_000)).name === "A") {
        await playOthersTurn(a, b, false);
        continue;
      }
      await tidy(b.page);
      await sleep(3_000); // the words fade in, and the marks come with the API's answer
      await b.page.screenshot({ path: `${OUT_DIR}choose-${++chosen}.png` });
      const offered = await readOffered(b);
      const scene = left.find((word) => offered.includes(word));
      const word =
        !imageDone && offered.includes(IMAGE_WORD) ? IMAGE_WORD : (scene ?? offered[0] ?? "");
      step(`B is offered ${offered.join(" / ")}; picks "${word}"`);
      const before = await worker.evaluate(readStatus);
      const statuses = pollStatus(worker, Date.now());
      const choices = b.page.locator(SELECTORS.wordChoice).filter({ visible: true });
      await pressInPage(choices.filter({ hasText: exactText(word) }).first());
      await waitForTurn(b, 10_000);
      await tidy(b.page);
      if (word === IMAGE_WORD) {
        await statuses.final(20_000, before); // no-match: the note is there
        await dropImage(contextB, b.page, `${OUT_DIR}bottle.svg`);
        await untilStatus(worker, (status) => status?.kind === "done", 60_000);
        await sleep(500);
        await b.page.screenshot({ path: `${OUT_DIR}image-${word}.png` });
        imageDone = true;
      } else if (word === scene) {
        for (const part of PART_WAY) {
          await untilStatus(
            worker,
            (status) => status?.kind === "drawing" && status.progress >= part,
            60_000,
          );
          await b.page.screenshot({ path: `${OUT_DIR}drawing-${word}-${part * 100}.png` });
        }
        const status = await statuses.final(60_000, before);
        step(`B's status: ${JSON.stringify(status)}`);
        await sleep(500);
        await shootWithPopup(contextB, b.page, extensionId, word);
        left.splice(left.indexOf(word), 1);
        scenes += 1;
      }
      await statuses.stop();
      await guess(a, b, [word]);
    }
    step(`the pictures are in ${OUT_DIR}`);
  } finally {
    await browsers.close();
  }
}

/** No ads, and the mouse where it lights nothing up. */
async function tidy(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `${LOBBY_SELECTORS.adFrames} { visibility: hidden !important; }`,
  });
  await page.mouse.move(SIZE.width - 2, SIZE.height - 2);
}

async function readOffered({ page }: Player): Promise<string[]> {
  const texts = await page
    .locator(SELECTORS.wordChoice)
    .filter({ visible: true })
    .allTextContents();
  return texts.map((text) => text.trim());
}

async function untilStatus(
  worker: Parameters<typeof pollStatus>[0],
  reached: (status: Awaited<ReturnType<typeof readStatus>>) => boolean,
  timeoutMs: number,
): Promise<void> {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(50)) {
    if (reached(await worker.evaluate(readStatus))) return;
  }
  throw new Error("the drawing didn't get that far");
}

/** A real drop of a file on the middle of the canvas. */
async function dropImage(context: BrowserContext, page: Page, path: string): Promise<void> {
  const box = await page.locator(SELECTORS.canvas).boundingBox();
  if (box === null) throw new Error("no canvas");
  const cdp = await context.newCDPSession(page);
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const data = { items: [], files: [path], dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const) {
    await cdp.send("Input.dispatchDragEvent", { type, ...at, data });
  }
  await cdp.detach();
}

async function shootWelcome(context: BrowserContext, extensionId: string): Promise<void> {
  const page = await context.newPage();
  await page.setViewportSize(SIZE);
  await page.goto(`chrome-extension://${extensionId}/welcome.html`);
  await sleep(300);
  const welcome = await page.screenshot({ fullPage: true });
  await compose(
    page,
    [{ png: welcome, style: "top:0;left:50%;height:100%;transform:translateX(-50%)" }],
    `${OUT_DIR}welcome.png`,
  );
  await page.close();
}

/** The popup with the default settings, over the game at the top right, where it opens. */
async function shootWithPopup(
  context: BrowserContext,
  game: Page,
  extensionId: string,
  word: string,
): Promise<void> {
  const behind = await game.screenshot();
  const [worker] = context.serviceWorkers();
  await worker?.evaluate(writeSettings, { ...DEFAULT_SETTINGS, enabled: true });
  const page = await context.newPage();
  // Only as tall as its content, as the real popup is.
  await page.setViewportSize({ width: 360, height: 100 });
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForFunction(() => document.querySelector("#status")?.textContent !== "…");
  await sleep(300);
  const popup = await page.screenshot({ fullPage: true });
  await page.setViewportSize(SIZE);
  await compose(
    page,
    [
      { png: behind, style: "inset:0;width:100%;height:100%" },
      {
        png: popup,
        style:
          "top:8px;right:16px;border-radius:8px;" +
          "box-shadow:0 10px 32px rgba(0,0,0,.35),0 0 0 1px rgba(0,0,0,.12)",
      },
    ],
    `${OUT_DIR}popup-${word}.png`,
  );
  await page.close();
  await worker?.evaluate(writeSettings, SETTINGS);
}

async function compose(
  page: Page,
  layers: { png: Buffer; style: string }[],
  out: string,
): Promise<void> {
  const images = layers.map(
    ({ png, style }) =>
      `<img style="position:absolute;${style}" src="data:image/png;base64,${png.toString("base64")}">`,
  );
  await page.goto("about:blank");
  await page.setContent(
    `<body style="margin:0;width:${SIZE.width}px;height:${SIZE.height}px;overflow:hidden;` +
      `position:relative;background:#fff">${images.join("")}</body>`,
  );
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  await page.screenshot({ path: out, clip: { x: 0, y: 0, ...SIZE } });
}

await main();
