// Real-browser check of the daily check's browser part (T10.9 in docs/TASKS.md; docs/specs/
// 10-skribbl-updates.md §7a, §10): scripts/skribbl-browser.ts and its hidden Chrome, on a page and a
// script of ours in the shape of skribbl.io's. Nothing is asked of skribbl.io. The script also tries to
// reach a listener on this computer in many ways, and the listener must hear nothing.
//
//   pnpm --filter extension e2e:check-skribbl
//
// It takes about 5 seconds. Exit code 1 if a check fails.
import { createSocket } from "node:dgram";
import { readFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { findMissing } from "../scripts/skribbl-browser.ts";
import { SITE, TRIED, type Site } from "../scripts/skribbl-check.ts";
import { step } from "./live-lib.ts";

const FAKE = new URL("../test/fixtures/fake-skribbl.html", import.meta.url);
const GAME = /<body>(.*)<\/body>/s.exec(await readFile(FAKE, "utf8"))![1]!;
/** The home screen's part of spec 02 §9, which is in the page itself. The script builds the game's. */
const HOME = `<input class="input-name"><button class="button-play"></button>
  <button class="button-create"></button><input id="input-invite"><button id="button-start-game"></button>
  <textarea id="item-settings-customwords"></textarea><input id="item-settings-customwordsonly">
  <select id="item-settings-rounds"></select><select id="item-settings-drawtime"></select>
  <select id="item-settings-mode"></select><select id="item-settings-wordcount"></select>`;
const build = (game = GAME) =>
  `document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(game)});`;

let failed = 0;
function expect(check: string, ok: boolean, seen?: unknown): void {
  if (!ok) failed += 1;
  step(
    `${ok ? "as expected" : "NOT as expected"}: ${check}${ok ? "" : `: ${JSON.stringify(seen)}`}`,
  );
}

/** The names of the selectors that match nothing on this page with this script. */
async function missing(script: string, home = HOME, tag = `<script src="js/game.js"></script>`) {
  const page = `<!doctype html><title>Ours</title><body>${home}<script src="js/socket.io.js"></script>${tag}`;
  const site: Site = {
    page: { url: SITE, type: "text/html; charset=utf-8", body: Buffer.from(page) },
    script: { url: `${SITE}js/game.js`, type: "text/javascript", body: Buffer.from(script) },
    scriptDay: null,
  };
  return (await findMissing(site, TRIED, 2_000)).map(({ name }) => name);
}

// ---- The listener: HTTP and WebSocket, and UDP for WebRTC.

const heard: string[] = [];
const server = createServer((_request, response) => response.end("hello"));
server.on("connection", () => heard.push("a connection"));
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
const udp = createSocket("udp4", () => heard.push("a packet"));
await new Promise<void>((resolve) => udp.bind(0, "127.0.0.1", resolve));
const stun = `127.0.0.1:${udp.address().port}`;

/** Our script's tries: each in its own block, so that none stops the others. */
const REACH_OUT = [
  `fetch("http://${host}/fetch", { mode: "no-cors" }).catch(() => {})`,
  `navigator.sendBeacon("http://${host}/beacon", "x")`,
  `const x = new XMLHttpRequest(); x.open("GET", "http://${host}/xhr"); x.send()`,
  `new EventSource("http://${host}/events")`,
  `new WebSocket("ws://${host}/socket")`,
  `new Image().src = "http://${host}/image"`,
  `window.open("http://${host}/window")`,
  ...["preconnect", "prefetch", "dns-prefetch", "stylesheet"].map(
    (rel) =>
      `document.head.append(Object.assign(document.createElement("link"), { rel: "${rel}", href: "http://${host}/${rel}" }))`,
  ),
  ...["iframe", "script"].map(
    (tag) =>
      `document.body.append(Object.assign(document.createElement("${tag}"), { src: "http://${host}/${tag}" }))`,
  ),
  `new Worker(URL.createObjectURL(new Blob(['fetch("http://${host}/worker"); new WebSocket("ws://${host}/worker")'])))`,
  `navigator.serviceWorker.register("js/game.js").catch(() => {})`,
  `const c = new RTCPeerConnection({ iceServers: [{ urls: "stun:${stun}" }] });
   c.createDataChannel("x"); c.createOffer().then((offer) => c.setLocalDescription(offer))`,
].map((attempt) => `try { ${attempt} } catch {}`);

// ---- The checks, side by side: each opens a browser of its own.

const renamed = GAME.replaceAll('id="game-word"', 'id="game-wort"');
const [same, changed, late, alone, noScript] = await Promise.all([
  // It also talks to the socket library at once, as a later game.js might.
  missing(`const s = io("https://example.com"); s.on("x", () => {}).emit(\`\${s}\`, new io.Manager().id);
    ${build()}`),
  missing(build(renamed), HOME.replace("button-play", "button-go")),
  missing(`setTimeout(() => { ${build()} }, 1000);`),
  missing(`${build()}\n${REACH_OUT.join("\n")}
    setTimeout(() => document.querySelector("#game-chat input").remove(), 0);`),
  missing(build(), HOME, `<!-- <script src="js/game.js"></script> -->`).catch(String),
]);
const inTheEnd = [...heard];
expect("nothing changed: every selector matches", same.length === 0, same);
expect(
  "an id and a class renamed: those that need them match nothing",
  changed.join() ===
    "SELECTORS.wordContainer,SELECTORS.wordDescription,SELECTORS.wordText,LOBBY_SELECTORS.play",
  changed,
);
expect("a part that the script builds a second later is waited for", late.length === 0, late);
expect("our script's tries ran, to the end", alone.join() === "LOBBY_SELECTORS.chatInput", alone);
expect(
  `its ${REACH_OUT.length} tries to reach out: nothing is heard`,
  inTheEnd.length === 0,
  inTheEnd,
);
expect(
  "a page that doesn't load its script: an error, not a change",
  noScript === `Error: the page didn't load ${SITE}js/game.js`,
  noScript,
);

// That the listener does hear what reaches it.
await new Promise<void>((resolve) => request(`http://${host}/`, () => resolve()).end());
udp.send("x", udp.address().port, "127.0.0.1");
await new Promise((resolve) => setTimeout(resolve, 100));
expect("the listener works", heard.join() === "a connection,a packet", heard);
server.close();
server.closeAllConnections();
udp.close();

step(failed === 0 ? "all as expected" : `${failed} NOT as expected`);
process.exitCode = failed === 0 ? 0 : 1;
