// @vitest-environment node
// T10.9: the daily check of skribbl.io (docs/specs/10-skribbl-updates.md §7a, §10), with stand-ins for its
// page and script, for the browser and for GitHub's issues. Nothing here asks skribbl.io for anything.
// The browser part is tested by e2e/check-skribbl.ts.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import workflow from "../../../.github/workflows/skribbl-check.yml?raw";
import seenFile from "../scripts/skribbl-seen.json?raw";
import {
  checkSkribbl,
  fetchSite,
  issueFor,
  LEFT_OUT,
  TRIED,
  type NamedSelector,
  type Seen,
} from "../scripts/skribbl-check";
import { LOBBY_SELECTORS, SELECTORS } from "../src/skribbl/selectors";

const PAGE = `<!doctype html><title>Ours</title>
<script src="js/socket.io.js"></script><script src="js/game.js"></script>`;
const SCRIPT = "document.title = 'ours';";
const NEW_SCRIPT = "document.title = 'ours, another one';";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const SEEN: Seen = { gameJsSha256: sha256(SCRIPT), lookedAt: "2026-12-20" };
const GITHUB = { api: "https://api.github.test", repository: "us/ours", token: "a-token" };
const ISSUES = `${GITHUB.api}/repos/us/ours/issues`;

type Request = { method: string; url: string; init: RequestInit };
type FakeIssue = { title: string; body: string | null; state: string; html_url: string };
type Answer = { status?: number; type?: string; body: string; modified?: string };

/** skribbl.io, a browser and GitHub, as the check sees them. */
function world() {
  const state = {
    page: { type: "text/html; charset=utf-8", body: PAGE } as Answer | Error,
    script: {
      type: "application/javascript; charset=UTF-8",
      body: SCRIPT,
      modified: "Wed, 16 Dec 2026 11:29:12 GMT",
    } as Answer | Error,
    /** What the browser finds no match for. */
    missing: [] as string[],
    issues: [] as FakeIssue[],
    /** GitHub's answer to every request, if not the usual one. */
    githubStatus: 200,
    seen: JSON.stringify(SEEN),
    requests: [] as Request[],
    said: [] as string[],
    written: [] as string[],
  };

  function answer(from: Answer | Error): Response {
    if (from instanceof Error) throw from;
    const headers = new Headers({ "content-type": from.type ?? "" });
    if (from.modified !== undefined) headers.set("last-modified", from.modified);
    return new Response(from.body, { status: from.status ?? 200, headers });
  }
  const get: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    state.requests.push({ method, url, init });
    if (url === "https://skribbl.io/") return answer(state.page);
    if (url.startsWith("https://skribbl.io/")) return answer(state.script);
    if (!url.startsWith(ISSUES)) throw new Error(`nobody should ask for ${url}`);
    if (state.githubStatus !== 200) return new Response("no", { status: state.githubStatus });
    if (method === "POST") {
      const { title, body } = JSON.parse(String(init.body)) as { title: string; body: string };
      const html_url = `https://github.test/issues/${state.issues.length + 1}`;
      const issue = { title, body, state: "open", html_url };
      state.issues.unshift(issue); // GitHub gives the newest first
      return Response.json(issue, { status: 201 });
    }
    const query = new URL(url).searchParams;
    const [size, page] = [Number(query.get("per_page")), Number(query.get("page"))];
    const listed = state.issues.filter((i) => query.get("state") === "all" || i.state === "open");
    return Response.json(listed.slice((page - 1) * size, page * size));
  };

  const run = (options: { accept?: boolean; today?: string; github?: null } = {}) =>
    checkSkribbl({
      accept: options.accept ?? false,
      today: options.today ?? "2026-12-24",
      readSeen: () => state.seen,
      writeSeen: (text) => state.written.push(text),
      github: options.github === null ? null : GITHUB,
      say: (text) => state.said.push(text),
      get,
      findMissing: async (_site, selectors) =>
        selectors.filter(({ name }) => state.missing.includes(name)),
    });
  /** What was asked of GitHub. */
  const github = () => state.requests.filter(({ url }) => url.startsWith(GITHUB.api));
  const posted = () => github().filter(({ method }) => method !== "GET").length;
  return { state, get, run, github, posted };
}
const script = (body: string, more: Partial<Answer> = {}): Answer => ({
  type: "application/javascript",
  body,
  ...more,
});

describe("the selectors (spec 10 §7a)", () => {
  const all = [
    ...Object.keys(SELECTORS).map((name) => `SELECTORS.${name}`),
    ...Object.keys(LOBBY_SELECTORS).map((name) => `LOBBY_SELECTORS.${name}`),
  ];

  it("leaves out exactly the three that aren't on a page that has just loaded", () => {
    expect(all.filter((name) => !TRIED.some((tried) => tried.name === name))).toEqual([
      "SELECTORS.wordChoice",
      "LOBBY_SELECTORS.wordChoice",
      "LOBBY_SELECTORS.adFrames",
    ]);
    expect(LEFT_OUT).toHaveLength(3);
  });

  it("tries every other one, as selectors.ts has it", () => {
    expect(TRIED).toHaveLength(all.length - 3);
    expect(TRIED).toContainEqual({ name: "SELECTORS.wordText", selector: SELECTORS.wordText });
    expect(TRIED).toContainEqual({ name: "LOBBY_SELECTORS.play", selector: LOBBY_SELECTORS.play });
  });
});

describe("nothing changed", () => {
  it("says so, with no issue", async () => {
    const { state, run, github } = world();
    expect(await run()).toBe(true);
    expect(state.said).toEqual([
      `Nothing changed on skribbl.io: all ${TRIED.length} selectors match, and game.js is the one looked at on 2026-12-20.`,
    ]);
    expect(github()).toEqual([]);
    expect(state.written).toEqual([]);
  });

  it("asks skribbl.io for its two files and nothing else, and says nothing about us", async () => {
    const { state, run } = world();
    await run();
    expect(state.requests.map(({ method, url }) => [method, url])).toEqual([
      ["GET", "https://skribbl.io/"],
      ["GET", "https://skribbl.io/js/game.js"],
    ]);
    for (const { init } of state.requests) {
      expect(Object.keys(init).sort()).toEqual(["redirect", "signal"]);
      expect(init.redirect).toBe("error");
    }
  });
});

describe("something changed: one issue that says what", () => {
  it("a selector gone", async () => {
    const { state, run } = world();
    state.missing = ["SELECTORS.wordText"];
    expect(await run()).toBe(true);
    expect(state.issues).toHaveLength(1);
    const { title, body } = state.issues[0]!;
    expect(title).toBe("skribbl.io changed: 1 selector matches nothing");
    expect(body!.split("\n\n")).toEqual([
      "Found by the daily check on 2026-12-24 (`docs/specs/10-skribbl-updates.md` §7a).",
      "**These selectors match nothing any more, so AutoSketch may not work:**\n- `SELECTORS.wordText`: `#game-word .word`",
      "**What to do**\n" +
        "1. Find the new markup on skribbl.io. Change `apps/extension/src/skribbl/selectors.ts`, `docs/specs/02-skribbl-integration.md` and the fake page in `apps/extension/test/fixtures/`.\n" +
        "2. Run `pnpm -r test`, then `pnpm --filter extension e2e:live`, which plays a real turn in a private room.\n" +
        "3. Release a new version: installed copies need it.",
      "Then close this issue. The same change won't open another one.",
      expect.stringMatching(/^<!-- skribbl-check:[0-9a-f]{16} -->$/),
    ]);
    expect(state.said).toEqual([
      "**skribbl.io changed: 1 selector matches nothing**",
      "Opened an issue: https://github.test/issues/1",
    ]);
  });

  it("another script", async () => {
    const { state, run } = world();
    state.script = script(NEW_SCRIPT, { modified: "Tue, 05 Jan 2027 23:10:00 GMT" });
    expect(await run()).toBe(true);
    expect(state.issues).toHaveLength(1);
    const { title, body } = state.issues[0]!;
    expect(title).toBe("skribbl.io changed: game.js is another one");
    expect(body!.split("\n\n").slice(1, 4)).toEqual([
      "**`game.js` is another one:**\n" +
        `- known: \`${sha256(SCRIPT)}\`, looked at on 2026-12-20\n` +
        `- now: \`${sha256(NEW_SCRIPT)}\`, on skribbl.io's server since 2027-01-05`,
      "Every selector still matches, but the game may behave in another way now.",
      "**What to do**\n" +
        "1. Run `pnpm --filter extension e2e:live`, which plays a real turn in a private room. If something is wrong, compare the game with `docs/specs/02-skribbl-integration.md`.\n" +
        "2. Run `pnpm --filter extension check:skribbl --accept`, which stores the new hash in `apps/extension/scripts/skribbl-seen.json`, and commit that file.",
    ]);
  });

  it("both, in one issue", async () => {
    const { state, run } = world();
    state.script = script(NEW_SCRIPT);
    state.missing = ["SELECTORS.clock", "LOBBY_SELECTORS.play"];
    expect(await run()).toBe(true);
    expect(state.issues).toHaveLength(1);
    const { title, body } = state.issues[0]!;
    expect(title).toBe("skribbl.io changed: 2 selectors match nothing, game.js is another one");
    expect(body).toContain(
      "- `SELECTORS.clock`: `#game-clock .text`\n- `LOBBY_SELECTORS.play`: `button.button-play`\n\nThe ones in `LOBBY_SELECTORS` are for our live tests only.",
    );
    expect(body).toContain(`- now: \`${sha256(NEW_SCRIPT)}\`\n\n`); // the server gave no date
    expect(body).not.toContain("Every selector still matches");
    expect(body).toMatch(/3\. Release a new version.*\n4\. Run `pnpm .* check:skribbl --accept`/);
  });

  it("only one of the live tests' own: nothing to release", () => {
    const missing = TRIED.filter(({ name }) => name === "LOBBY_SELECTORS.play");
    const { text } = issueFor({ missing, script: null }, "2026-12-24");
    expect(text).toContain("**These selectors match nothing any more:**");
    expect(text).not.toContain("Release");
  });

  it("goes to GitHub as an issue of this repository, with the job's token", async () => {
    const { state, run, github } = world();
    state.missing = ["SELECTORS.wordText"];
    await run();
    expect(github().map(({ method, url }) => [method, url])).toEqual([
      ["GET", `${ISSUES}?state=all&per_page=100&page=1`],
      ["POST", ISSUES],
    ]);
    for (const { init } of github()) {
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer a-token");
    }
  });

  it("without GitHub, on a computer of ours: shown instead", async () => {
    const { state, run, github } = world();
    state.missing = ["SELECTORS.wordText"];
    expect(await run({ github: null })).toBe(false);
    expect(state.said).toHaveLength(2);
    expect(state.said[1]).toContain("- `SELECTORS.wordText`: `#game-word .word`");
    expect(state.said[1]).not.toContain("issue");
    expect(github()).toEqual([]);
  });
});

describe("one issue per change, not one a day", () => {
  it.each(["open", "closed"])("the next day, with the first one %s: no second", async (now) => {
    const { state, run, posted } = world();
    state.script = script(NEW_SCRIPT);
    state.missing = ["SELECTORS.wordText"];
    await run();
    state.issues[0]!.state = now;
    state.said = [];
    expect(await run({ today: "2026-12-25" })).toBe(true);
    expect([state.issues.length, posted()]).toEqual([1, 1]);
    expect(state.said[1]).toBe("There is an issue about it already: https://github.test/issues/1");
  });

  it("finds it behind a hundred newer ones, some of them without a text", async () => {
    const { state, run, posted } = world();
    state.missing = ["SELECTORS.wordText"];
    await run();
    const other = { title: "", body: null, state: "open", html_url: "" };
    state.issues.unshift(...Array.from({ length: 100 }, () => other));
    expect(await run()).toBe(true);
    expect(posted()).toBe(1);
  });

  it("another change: another one", async () => {
    const { state, run } = world();
    state.missing = ["SELECTORS.wordText"];
    await run();
    state.missing = ["SELECTORS.wordText", "SELECTORS.clock"];
    await run();
    state.script = script(NEW_SCRIPT);
    await run();
    state.script = script(`${NEW_SCRIPT} // and again`);
    await run();
    expect(state.issues).toHaveLength(4);
  });

  it("another selector tried under the same name, and still nothing: another one", () => {
    const gone = (selector: string): NamedSelector => ({ name: "SELECTORS.clock", selector });
    const print = (selector: string) =>
      issueFor({ missing: [gone(selector)], script: null }, "2026-12-24").fingerprint;
    expect(print("#clock")).not.toBe(print("#game-clock"));
    expect(print("#clock")).toBe(print("#clock"));
  });
});

describe("the check can't be done: it fails, and there is no issue", () => {
  const html = (body: string, more: Partial<Answer> = {}): Answer => ({
    type: "text/html",
    body,
    ...more,
  });
  const unreachable = new TypeError("fetch failed", {
    cause: new Error("getaddrinfo ENOTFOUND skribbl.io"),
  });
  it.each<[string, { page?: Answer | Error; script?: Answer | Error }, string]>([
    [
      "the site is down",
      { page: unreachable },
      "https://skribbl.io/ can't be reached: getaddrinfo ENOTFOUND skribbl.io",
    ],
    ["it refuses", { page: html(PAGE, { status: 403 }) }, "https://skribbl.io/ answered 403"],
    ["the page isn't one", { page: script(SCRIPT) }, "https://skribbl.io/ isn't text/html"],
    [
      "the page names no game.js",
      { page: html("<h1>Back soon</h1><script src='js/minigame.js'></script>") },
      "https://skribbl.io/ names no game.js",
    ],
    [
      "it names one of somebody else's",
      { page: html(`<script src="https://example.com/game.js"></script>`) },
      "https://skribbl.io/ names a game.js elsewhere",
    ],
    [
      "the script is gone",
      { script: script("", { status: 404 }) },
      "https://skribbl.io/js/game.js answered 404",
    ],
    [
      "an error page in place of the script",
      { script: html("<h1>Oops</h1>") },
      "https://skribbl.io/js/game.js isn't javascript",
    ],
    [
      "the script can't be reached",
      { script: new Error("The operation timed out") },
      "https://skribbl.io/js/game.js can't be reached: The operation timed out",
    ],
  ])("%s", async (_case, site, message) => {
    const { state, run, github } = world();
    Object.assign(state, site);
    await expect(run()).rejects.toThrow(message);
    await expect(run({ accept: true })).rejects.toThrow(message);
    expect(github()).toEqual([]);
    expect(state.written).toEqual([]);
  });

  it("GitHub refuses: fails too, and opens nothing it couldn't look for first", async () => {
    const { state, run, posted } = world();
    state.missing = ["SELECTORS.wordText"];
    state.githubStatus = 403;
    await expect(run()).rejects.toThrow("GitHub answered 403 to GET issues");
    expect(posted()).toBe(0);
  });
});

describe("--accept", () => {
  it("stores the hash and the day, and nothing else", async () => {
    const { state, run, github } = world();
    state.script = script(NEW_SCRIPT);
    expect(await run({ accept: true, today: "2027-01-06" })).toBe(true);
    expect(state.written).toEqual([
      `{\n  "gameJsSha256": "${sha256(NEW_SCRIPT)}",\n  "lookedAt": "2027-01-06"\n}\n`,
    ]);
    expect(state.said).toHaveLength(1);
    expect(github()).toEqual([]);

    state.seen = state.written[0]!;
    expect(await run({ today: "2027-01-07" })).toBe(true);
    expect(state.issues).toEqual([]);
  });

  it("still names the selectors that match nothing", async () => {
    const { state, run } = world();
    state.missing = ["SELECTORS.wordText"];
    expect(await run({ accept: true })).toBe(false);
    expect(state.written).toHaveLength(1);
    expect(state.said[1]).toBe(
      "But these selectors match nothing:\n- `SELECTORS.wordText`: `#game-word .word`",
    );
  });

  it("the file in the repository has just these two, and none of skribbl.io's code", () => {
    expect(JSON.parse(seenFile)).toEqual({
      gameJsSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      lookedAt: expect.stringMatching(/^20\d\d-\d\d-\d\d$/),
    });
  });
});

describe("finding game.js in the page", () => {
  it.each([
    [`<script src="js/game.js?v=12"></script>`, "https://skribbl.io/js/game.js?v=12"],
    [`<script defer src='/static/game.js'></script>`, "https://skribbl.io/static/game.js"],
    [`<SCRIPT async SRC="game.js"></SCRIPT>`, "https://skribbl.io/game.js"],
    [
      `<script src="js/minigame.js"></script><script src="js/game.js"></script>`,
      "https://skribbl.io/js/game.js",
    ],
  ])("%s", async (body, url) => {
    const { state, get } = world();
    state.page = { type: "text/html", body };
    const site = await fetchSite(get);
    expect(site.script.url).toBe(url);
    expect(site.script.body.toString()).toBe(SCRIPT);
    expect(site.scriptDay).toBe("2026-12-16");
  });
});

describe("the job on GitHub (.github/workflows/skribbl-check.yml)", () => {
  const lines = workflow.split(/\r?\n/).map((line) => line.trim());

  it("runs once a day, not at the full hour, and by hand", () => {
    const [, minute, hour] = /cron: "(\d+) (\d+) \* \* \*"/.exec(workflow)!.map(Number);
    expect(minute).toBeGreaterThan(5);
    expect(minute).toBeLessThan(55);
    expect(hour).toBeLessThan(24);
    expect(workflow.match(/cron:/g)).toHaveLength(1);
    expect(lines).toContain("workflow_dispatch:");
    expect(lines).toContain("- run: pnpm --filter extension check:skribbl");
  });

  it("may read the code and write issues, with GitHub's own token and no other secret", () => {
    expect(workflow).toMatch(
      /\npermissions:\r?\n {2}contents: read\r?\n {2}issues: write\r?\n\r?\n/,
    );
    expect(workflow.match(/permissions:/g)).toHaveLength(1);
    expect(workflow.match(/\$\{\{.*?\}\}/g)).toEqual(["${{ github.token }}"]);
  });

  it("uses only GitHub's own steps, each fixed to one commit", () => {
    const used = lines.filter((line) => line.includes("uses:"));
    expect(used.length).toBeGreaterThan(0);
    for (const line of used) {
      expect(line).toMatch(/^- uses: actions\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    }
  });
});
