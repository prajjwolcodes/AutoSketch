// T10.9: the daily check of skribbl.io (docs/specs/10-skribbl-updates.md §7a): what it fetches, compares
// and reports. check-skribbl.ts is the command, skribbl-browser.ts the part that needs a browser.
// Of what skribbl.io sends, only its script's hash and date get into the issue or a file.
import { createHash } from "node:crypto";
import { LOBBY_SELECTORS, SELECTORS } from "../src/skribbl/selectors.ts";

export const SITE = "https://skribbl.io/";
const TIMEOUT_MS = 30_000;

/** `type` is the content type that the server gave. */
export type SiteFile = { url: string; type: string; body: Buffer };
/** The home page and the `game.js` that it names. `scriptDay`: when the server got that one. */
export type Site = { page: SiteFile; script: SiteFile; scriptDay: string | null };

/** skribbl-seen.json: the `game.js` that we know, and the day somebody looked at it. */
export type Seen = { gameJsSha256: string; lookedAt: string };

/** A selector with its name in selectors.ts. */
export type NamedSelector = { name: string; selector: string };

/**
 * Not there on a page that has just loaded (spec 10 §7a): the offered words, which are there only while
 * the drawer chooses, and the frames of the ads, which are blocked.
 */
export const LEFT_OUT: readonly string[] = [
  "SELECTORS.wordChoice",
  "LOBBY_SELECTORS.wordChoice",
  "LOBBY_SELECTORS.adFrames",
];
/** Every other selector of selectors.ts. */
export const TRIED: readonly NamedSelector[] = Object.entries({ SELECTORS, LOBBY_SELECTORS })
  .flatMap(([list, selectors]) =>
    Object.entries(selectors).map(([name, selector]) => ({ name: `${list}.${name}`, selector })),
  )
  .filter(({ name }) => !LEFT_OUT.includes(name));

/** What is another way than we know it: selectors that match nothing, and `game.js`, if it is. */
export type Change = {
  missing: readonly NamedSelector[];
  script: { known: Seen; sha256: string; day: string | null } | null;
};
export type Issue = { title: string; text: string; fingerprint: string };
export type GitHub = { api: string; repository: string; token: string };

export type CheckOptions = {
  /** The new `game.js` has been looked at: store its hash instead of reporting it. */
  accept: boolean;
  /** Today's date, as "2026-12-24". */
  today: string;
  /** The text of skribbl-seen.json. */
  readSeen(): string;
  writeSeen(text: string): void;
  /** Where to open an issue. Null on a computer of ours, where a change is only shown. */
  github: GitHub | null;
  /** Shows a paragraph (Markdown). */
  say(text: string): void;
  get: typeof fetch;
  /** Those of the selectors that match nothing on the page. */
  findMissing(site: Site, selectors: readonly NamedSelector[]): Promise<NamedSelector[]>;
};

/**
 * True if nothing changed or an issue says what did; with `accept`, if every selector matches.
 * Throws if the check couldn't be done.
 */
export async function checkSkribbl(options: CheckOptions): Promise<boolean> {
  const { accept, today, github, say, get } = options;
  const site = await fetchSite(get);
  const missing = await options.findMissing(site, TRIED);
  const sha256 = createHash("sha256").update(site.script.body).digest("hex");
  const known = JSON.parse(options.readSeen()) as Seen;

  if (accept) {
    const seen: Seen = { gameJsSha256: sha256, lookedAt: today };
    options.writeSeen(`${JSON.stringify(seen, null, 2)}\n`);
    say(`This game.js is known from now on: ${sha256}. Commit skribbl-seen.json.`);
    if (missing.length > 0) say(`But these selectors match nothing:\n${listed(missing)}`);
    return missing.length === 0;
  }

  const script = sha256 === known.gameJsSha256 ? null : { known, sha256, day: site.scriptDay };
  if (missing.length === 0 && script === null) {
    say(
      `Nothing changed on skribbl.io: all ${TRIED.length} selectors match, and game.js is the one ` +
        `looked at on ${known.lookedAt}.`,
    );
    return true;
  }
  const issue = issueFor({ missing, script }, today);
  say(`**${issue.title}**`);
  if (github === null) {
    say(issue.text);
    return false;
  }
  const { url, opened } = await openIssue(issue, github, get);
  say(opened ? `Opened an issue: ${url}` : `There is an issue about it already: ${url}`);
  return true;
}

/** Two requests, without anything in them that says who we are. */
export async function fetchSite(get: typeof fetch): Promise<Site> {
  const { file: page } = await download(get, SITE, "text/html");
  const source = /<script\b[^>]*\bsrc=["']((?:[^"']*\/)?game\.js(?:\?[^"']*)?)["']/i;
  const name = source.exec(page.body.toString("utf8"))?.[1];
  if (name === undefined) throw new Error(`${SITE} names no game.js`);
  const url = new URL(name, SITE);
  if (url.origin !== new URL(SITE).origin) throw new Error(`${SITE} names a game.js elsewhere`);
  const { file: script, day } = await download(get, url.href, "javascript");
  return { page, script, scriptDay: day };
}

async function download(
  get: typeof fetch,
  url: string,
  type: string,
): Promise<{ file: SiteFile; day: string | null }> {
  const response = await get(url, {
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: unknown) => {
    throw new Error(`${url} can't be reached: ${reason(error)}`);
  });
  if (response.status !== 200) throw new Error(`${url} answered ${response.status}`);
  const sentType = response.headers.get("content-type") ?? "";
  if (!sentType.includes(type)) throw new Error(`${url} isn't ${type}`);
  const body = Buffer.from(await response.arrayBuffer());
  const modified = Date.parse(response.headers.get("last-modified") ?? "");
  return {
    file: { url, type: sentType, body },
    day: Number.isNaN(modified) ? null : new Date(modified).toISOString().slice(0, 10),
  };
}

/** `fetch` hides why it failed in the error's cause. */
function reason(error: unknown): string {
  const { message, cause } = error as { message?: unknown; cause?: { message?: unknown } };
  return String(cause?.message ?? message ?? error);
}

const listed = (selectors: readonly NamedSelector[]) =>
  selectors.map(({ name, selector }) => `- \`${name}\`: \`${selector}\``).join("\n");

/** The issue for a change. The same change gives the same fingerprint, whatever the day. */
export function issueFor({ missing, script }: Change, today: string): Issue {
  const title: string[] = [];
  const text = [`Found by the daily check on ${today} (\`docs/specs/10-skribbl-updates.md\` §7a).`];
  const steps: string[] = [];

  if (missing.length > 0) {
    // The lobby's selectors are for our live tests only, so they need no release.
    const lobby = missing.filter(({ name }) => name.startsWith("LOBBY_SELECTORS."));
    const broken = missing.length > lobby.length;
    title.push(
      `${missing.length} selector${missing.length === 1 ? " matches" : "s match"} nothing`,
    );
    text.push(
      `**These selectors match nothing any more${broken ? ", so AutoSketch may not work" : ""}:**\n` +
        listed(missing),
    );
    if (lobby.length > 0) text.push("The ones in `LOBBY_SELECTORS` are for our live tests only.");
    steps.push(
      "Find the new markup on skribbl.io. Change `apps/extension/src/skribbl/selectors.ts`, " +
        "`docs/specs/02-skribbl-integration.md` and the fake page in `apps/extension/test/fixtures/`.",
      "Run `pnpm -r test`, then `pnpm --filter extension e2e:live`, which plays a real turn in a " +
        "private room.",
    );
    if (broken) steps.push("Release a new version: installed copies need it.");
  }

  if (script !== null) {
    const { known, sha256, day } = script;
    title.push("game.js is another one");
    text.push(
      "**`game.js` is another one:**\n" +
        `- known: \`${known.gameJsSha256}\`, looked at on ${known.lookedAt}\n` +
        `- now: \`${sha256}\`${day === null ? "" : `, on skribbl.io's server since ${day}`}`,
    );
    if (missing.length === 0) {
      text.push("Every selector still matches, but the game may behave in another way now.");
      steps.push(
        "Run `pnpm --filter extension e2e:live`, which plays a real turn in a private room. If " +
          "something is wrong, compare the game with `docs/specs/02-skribbl-integration.md`.",
      );
    }
    steps.push(
      "Run `pnpm --filter extension check:skribbl --accept`, which stores the new hash in " +
        "`apps/extension/scripts/skribbl-seen.json`, and commit that file.",
    );
  }

  text.push(`**What to do**\n${steps.map((step, i) => `${i + 1}. ${step}`).join("\n")}`);
  const found = [missing.map(({ name, selector }) => [name, selector]), script?.sha256];
  return {
    title: `skribbl.io changed: ${title.join(", ")}`,
    text: text.join("\n\n"),
    fingerprint: createHash("sha256").update(JSON.stringify(found)).digest("hex").slice(0, 16),
  };
}

/** Opens the issue, unless there is one with its fingerprint, open or closed. */
export async function openIssue(
  issue: Issue,
  { api, repository, token }: GitHub,
  get: typeof fetch,
): Promise<{ url: string; opened: boolean }> {
  type Known = { html_url: string; body: string | null };
  const issues = `${api}/repos/${repository}/issues`;
  async function ask<T>(url: string, init: RequestInit = {}): Promise<T> {
    const response = await get(url, {
      ...init,
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`GitHub answered ${response.status} to ${init.method ?? "GET"} issues`);
    }
    return (await response.json()) as T;
  }

  const mark = `<!-- skribbl-check:${issue.fingerprint} -->`;
  for (let page = 1; ; page++) {
    const some = await ask<Known[]>(`${issues}?state=all&per_page=100&page=${page}`);
    const same = some.find(({ body }) => body?.includes(mark));
    if (same !== undefined) return { url: same.html_url, opened: false };
    if (some.length < 100) break;
  }
  const { html_url: url } = await ask<Known>(issues, {
    method: "POST",
    body: JSON.stringify({
      title: issue.title,
      body: `${issue.text}\n\nThen close this issue. The same change won't open another one.\n\n${mark}`,
    }),
  });
  return { url, opened: true };
}
