# Spec 10 — Resilience to skribbl.io updates

*Status: approved 2026-12-24 (M10, v1.3); the user moved the daily check (§7a) in from "Later".
**Built:** the daily check (T10.9). **Not yet:** the served selectors and the report (T10.5–T10.8).*

AutoSketch finds its way around skribbl.io's page by selectors (spec 02 §1). When skribbl.io changes
its markup, they stop matching, and today every copy waits for a new version to get through the
stores. Three things change that:
- **Served selectors** (§1–4): our API serves the current selectors as data. Copies that are ON pick
  up a fix within about an hour of our push.
- **A breakage report** (§5–7), off unless the user ticks it: a copy that finds the page changed
  tells us which selectors no longer match.
- **A daily check of our own** (§7a): a job on GitHub looks at skribbl.io's page and script once a day,
  and opens an issue when something changed. It needs no user's data.

## Decisions (approved 2026-12-24)
1. **A served set is used only if it is also newer than the built-in one** (§3). The request asked for
   "valid" and "same schema version". Without this third rule, a new version of the extension could go
   back to an older set still in its cache.
2. **If a served set doesn't fit the page and the built-in one does, the built-in one is used** (§3).
   So a mistake of ours can't break copies that work.
3. **A report is sent only if the page still counts as changed after a newer set was looked for** (§5).
   If a newer set fixes it, we know already.
4. **The time in a report is cut to the full hour** (§5). The minute tells us nothing, and could be
   matched with our host's request logs, which may hold IP addresses.
5. **Reports are read in the browser,** at `/api/v1/report`, with a password set as the environment
   variable `REPORTS_SECRET` (§7).
6. **Two new limits on what is sent as a word** (§4), so that a wrong selector can't send long pieces
   of the page.
7. **The new privacy and listing texts are in §8** and go live with the features, not before.
8. **The daily check looks, it doesn't play:** two requests to skribbl.io a day, no room and no game
   traffic (§7a).

## 1. What is served: `GET /api/v1/selectors`
```json
{
  "schema": 1,
  "version": 1,
  "selectors": { "wrapper": "#game-wrapper", "wordContainer": "#game-word", "…": "all 15 of spec 02 §1" },
  "toolbarHiddenClass": "toolbar-hidden",
  "toolIndex": { "brush": 0, "fill": 1 },
  "actionIndex": { "undo": 0, "clear": 1 },
  "brushSizes": [4, 10, 20, 32, 40],
  "black": "rgb(0, 0, 0)",
  "toolbarEvents": { "tool": "click", "color": "pointerdown", "size": "click", "action": "click" },
  "combinationJoiner": "+"
}
```
- **`schema`** is the shape. It changes only if older copies couldn't read a new set.
- **`version`** counts the changes of the values, up by at least 1 each time.
- `Cache-Control: public, s-maxage=86400`, as for every answer that changes only with a deploy. CORS and
  the rate limit are the usual ones (spec 04 §4).

**The check** (`parseSelectorSet` in `packages/shared`, written by hand like the other parsers there).
One wrong field, and the whole set is refused:

| Field | Must be |
|---|---|
| `schema` | equal to the extension's own `SELECTORS_SCHEMA` |
| `version` | a whole number from 1 |
| `selectors` | every one of the 15 names, each 1 to 200 characters, without `{ } ; @ < \ /`, backticks or line breaks |
| `toolbarHiddenClass` | a class name: letters, digits, `-`, `_`; up to 64 characters |
| `toolIndex`, `actionIndex` | whole numbers from 0 to 50 |
| `brushSizes` | the same five sizes, in any order |
| `black` | `rgb(r, g, b)` |
| `toolbarEvents` | each `"click"` or `"pointerdown"` |
| `combinationJoiner` | 1 to 5 characters, no letters or digits |

Names and fields the extension doesn't know are ignored, so a later set may add some.

**Not served:** which pages AutoSketch runs on (the manifest), all timing, the coordinate formula, the
events' contents, the lobby selectors (only our tests use them), and anything AutoSketch *does*.

**What this can't fix:** a change in how the game works. If it starts to check `isTrusted`, or no longer
hides the toolbar from the guessers, the extension itself needs an update.

## 2. Where the served set comes from
- **`selectors.ts` stays the only place** where selectors are written (CLAUDE.md). It gets
  `SELECTORS_VERSION`, starting at 1.
- **`pnpm --filter extension selectors`** writes `apps/api/data/selectors.json` from it. It stops if a
  value changed and the version didn't go up. A test fails if the two files differ.
- **When skribbl.io changes:**
  1. Find the new markup on the live site. Change `selectors.ts`, spec 02 and the fake page, and raise
     `SELECTORS_VERSION`.
  2. Run `pnpm --filter extension selectors` and the tests. Try the build on the live site: it has the
     new values built in.
  3. Commit and push. Vercel deploys it in about half a minute, and copies pick it up (§3).
  4. The next version of the extension has the new values built in.
  5. Tell the daily check that the new page is known: `pnpm --filter extension check:skribbl --accept`,
     and commit the file it writes (§7a).
- **Names stay.** Under one `schema` no name is removed or given another meaning. A set that older
  copies can't read gets its own address, `/api/v2/selectors`, and v1 stays for them.

## 3. How the extension uses it
**The background fetches** (`background/served-selectors.ts`), when a content script asks with
`REFRESH_SELECTORS`:
- **At most once an hour,** failed tries included. The time of the last try is written before the
  request goes out, in `chrome.storage.local`, so it also holds after a restart.
- One request at a time, 10 s timeout, `cache: "no-store"`.
- A valid answer replaces the stored set, also one with a lower version: after a rollback on Vercel the
  older set is the right one. Anything else leaves the stored set as it is.
- The answer to the message is only "done", also when nothing was due.

**The content script asks** when the page loads with the switch ON, when it is switched ON, and every 5
minutes while the page counts as changed (the background still keeps to the hour). It never waits for
the answer. While OFF it asks nothing (PRD NFR1).

**Which set is in use:**
1. The content script reads the stored set from `chrome.storage.local` and follows its changes, as it
   does with the settings. It checks the set again, and tries each selector for its syntax.
2. The served set is used if it passed, its `schema` is ours **and its `version` is higher than the
   built-in `SELECTORS_VERSION`**. Otherwise the built-in one is.
3. **It must fit the page:** `gameRoot` and every selector the self-check needs (spec 02 §8) match
   something, within the self-check's 5 s. This doesn't have to wait for a game: on skribbl.io's home
   page all of them match already *(seen 2026-12-24; of the 15, only `wordChoice` doesn't)*. If the
   set in use doesn't fit and the other one does, the other one is used.
4. **It changes only between turns,** never during one. The turn detector, the word watcher and the
   self-check are stopped, and start again with the new set. That reports nothing.

**In the code:** one module holds the set in use, and every module that touches the page reads it from
there at the moment it needs it. A test makes sure that nothing else in `src/` imports the built-in
values. The background needs only `combinationJoiner`, and follows rules 1 and 2. The word marks' style
sheet (spec 07 §4) puts the selector into `:is(…)`, so one with a comma in it works too.

**If neither set fits,** all is as today: "skribbl.io changed — AutoSketch needs an update".

## 4. Store rules, and the worst case
**This is data, not remote code.** Chrome's rules for Manifest V3
([Additional requirements](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements)):
- The extension "may reference and load data and other information sources that are external to the
  extension, but these external resources must not contain any logic".
- Allowed is "fetching a remote configuration file for A/B testing or determining enabled features,
  where all logic for the functionality is contained within the extension package".
- Forbidden is "building an interpreter to run complex commands fetched from a remote source, even if
  those commands are fetched as data".

The set says *where* things are on the page. *What* is done with them, in which order and when, is in the
package and can't be changed from outside. The set has no steps, no conditions and no text that is run;
its one choice, `click` or `pointerdown`, is between two events the package already sends.
[Edge's rules](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies)
warn against downloading a script and running it; there is no script here.

**What a wrong set could do.** Only we can serve one: it takes a push to this repository, or access to
our Vercel project.
- It works only on skribbl.io, only while the switch is ON. It can't run code, reach other sites or
  use other permissions.
- It could make AutoSketch click other elements of skribbl.io's page during your turn.
- It could make AutoSketch take other text on the page for your word, and send it to our server. Two
  limits keep that small:
  - a word over 64 characters is answered in the browser and not sent (today it is sent, and the
    server refuses it);
  - with more than 10 offered words, nothing is asked. The game offers at most 5.

## 5. The breakage report
**The setting:** `reportChanges` in `Settings` (spec 01), default **`false`**, also when missing or
invalid. In the popup, below the other settings: a checkbox "Send an anonymous report when skribbl.io
changes". Under it, always visible: "Off unless you tick it. Sends which parts of the page AutoSketch
can't find, its version and the hour. Never your words, name or room."

**When:** the self-check fails (spec 02 §8), neither set fits, and the answer to `REFRESH_SELECTORS` has
come (or 10 s have passed) and changed nothing. Then the content script tells the background with
`PAGE_CHANGED`, which carries the missing names.

**What the background does with it** (`background/change-report.ts`):
- Nothing if `reportChanges` or the switch is off.
- **Once per selector per day** (UTC): names already reported today are left out, and with none left
  nothing is sent. The day's names are in `chrome.storage.local`, written before the request goes out.
- One `POST /api/v1/report`, no second try, the answer ignored.

**What is in it,** and nothing else:
```json
{ "version": "0.4.0", "missing": ["wordText"], "time": "2027-01-05T14:00:00Z" }
```
`missing` holds names from spec 02 §1, never text from the page. `time` is cut to the hour.

- **Only what the self-check finds.** A drawing that misses a toolbar control shows the same error but
  sends nothing (§11).
- Settings sync between browsers. A copy older than v1.3 on another computer drops the field when it
  saves its own settings; the report is then off again.

## 6. Storing reports: `POST /api/v1/report`
- **Accepted:** `Content-Type: application/json`, at most 1,000 bytes, exactly the three fields:
  - `version`: like `0.4.0`, up to 20 characters;
  - `missing`: 1 to 15 different names of spec 02 §1;
  - `time`: a full hour in UTC, within 2 days of the server's clock.
- **Answers:** 204; 400 `{ "error": "bad-report" }` for anything else; 503 `{ "error": "no-storage" }` if
  Redis isn't set up or doesn't answer. All `no-store`.
- **Where:** the Upstash database of the rate limit. One list per day (UTC), key
  `autosketch:reports:<YYYY-MM-DD>`, each entry the three fields as JSON.
  - **30 days:** the list expires 30 days after its day *began*. So no report is kept longer than that.
  - **At most 1,000 a day.** More are dropped, still with a 204. So however much junk is sent, it all
    stays under 10 MB.
  - One small Lua script, like the rate limit's: 4 commands per report.
- **No IP address with it.** As for every request, the rate limit keeps the address for at most 60 s.
- **CORS stays GET only.** The extension doesn't need it: its background posts JSON straight to a host
  it has permission for, in Chrome and Edge *(seen 2026-12-24)*. A web page can't, because the browser
  first asks our server, which says no. So nobody's visitors can be made to send reports.
- Anyone can still post by hand. The fixed format, the rate limit and the daily maximum keep that harmless.

## 7. Reading reports: `GET /api/v1/report`
**For you:** open `https://auto-sketch.vercel.app/api/v1/report`. The browser asks for a name and a
password: any name, and the value of `REPORTS_SECRET`.
```json
{
  "total": 41,
  "bySelector": { "wordText": 40, "clock": 1 },
  "byVersion": { "0.4.0": 41 },
  "reports": [ { "version": "0.4.0", "missing": ["wordText"], "time": "2027-01-05T14:00:00Z" } ]
}
```
The newest report comes first, and the text is laid out to be read as it is.
- **Setting it up, once:** in Vercel, Settings → Environment Variables, add `REPORTS_SECRET` for
  Production, a long random password (at least 20 characters), then redeploy. It is never in the
  repository or the extension.
- **HTTP Basic,** compared in constant time. Wrong or missing: 401. Variable not set, or shorter than 20
  characters: 404, as if there were nothing. The password never goes into the address, because addresses
  end up in logs.
- `Cache-Control: no-store`. The rate limit covers guessing too.
- Storing doesn't need the secret; only reading does.

## 7a. The daily check
Off by default, the report of §5 will be on in few copies. So a job of ours looks too, once a day:
`.github/workflows/skribbl-check.yml` runs `pnpm --filter extension check:skribbl`.

**What it does**
1. **Fetches two files:** skribbl.io's home page, and the `game.js` that the page names. Nothing else is
   asked of skribbl.io, and nothing in the requests says who we are.
2. **Compares `game.js`** with the SHA-256 in `apps/extension/scripts/skribbl-seen.json`. The file holds
   the hash and the day it was looked at, never skribbl.io's code (CLAUDE.md).
3. **Tries every selector of `selectors.ts`,** `SELECTORS` and `LOBBY_SELECTORS`, each imported from
   there. It opens the two files in a hidden Chrome that can reach nothing else (below), and a stand-in
   that does nothing takes the place of the socket library. So no room is joined and no game traffic is
   sent. The script still runs, because it builds a part of the page, such as the toolbar.
4. **Opens a GitHub issue** if a selector matches nothing, or `game.js` is another one.

*(Tried 2026-12-24.)* 14 of the 15 game selectors and 13 of the 15 lobby ones match this way, with no
connection attempted; the whole check takes about 3 seconds. The other three can't, and the check leaves
them out:
- `wordChoice`, in both lists, exists only while words are offered. The box they go in (`wordChoices`)
  is checked, and a change in how the game fills it changes `game.js`;
- `adFrames` is there only once the ads have loaded, and they are blocked.

`game.js` does change now and then: that day's was from 16 December. A change that breaks nothing
opens an issue too, because the way the game behaves (spec 02 §3–§7) can change with every selector still
matching.

**How Chrome is shut in.** Every request but the two files is blocked. That alone isn't enough: a page
could still open a connection without a request, or send WebRTC packets *(measured 2026-12-24)*. So
Chrome is also started so that it finds no address, and so that WebRTC may not send past that; then
nothing gets out. Its sandbox is on, which Playwright leaves off otherwise, because the script isn't ours.

**The issue** names the selectors that no longer match, the old and the new hash, the day skribbl.io's
server gives for the file, and what to do: with a selector missing, find the new markup, change it as in
§2 and release a new version (from T10.5 on a push is enough, §2); with only the script changed, the live
tests (`e2e:live`), then `check:skribbl --accept`, which stores the new hash, and a commit. No other text
of skribbl.io's gets into it.
- **One per change, not one a day.** The issue carries a short fingerprint of what was found. While one
  with the same fingerprint exists, open or closed, no other is opened.
- **If skribbl.io can't be reached,** or answers with something else than the two files, the job fails and
  no issue is opened. GitHub then mails whoever last changed the job's schedule.

**Where to see the result:** on GitHub, "Actions", "skribbl.io check", the newest run. Its page says
"Nothing changed on skribbl.io" or links the issue. **Green** means that the check was done, also when it
found something: then the issue tells. **Red** means that it couldn't be done, and the page says why.
On a computer of ours, `pnpm --filter extension check:skribbl` does the same, but shows a change instead
of opening an issue.

**The job:** once a day, not at the full hour, when GitHub's queue is long; and by hand from the Actions
page. It has GitHub's own token for this repository, with `contents: read` and `issues: write`, and no
other secret. Chrome doesn't get the token. The job uses only GitHub's own steps, each fixed to one commit,
and runs no package's install script.
- **It starts once the file is on `main`.**
- **Cost:** a run takes about 20 seconds and counts as one minute *(first run, 2026-12-24)*. A private
  repository on the free plan has $12 a month included, at $0.006 a minute; this takes about $0.18 of it.
  Public repositories don't pay.
- **In a public repository,** GitHub switches scheduled jobs off after 60 days without activity.

## 8. Privacy page and store listing
Like spec 09 §8's, these texts go live with the features (T10.10). `test/privacy.test.tsx` checks the
page against the code's values. The daily check isn't in them: it has nothing to do with users.

**Privacy page**
- **"What leaves your browser".** The first sentence becomes: "Only what this list says, and only while
  the switch is on. The extension sends it to the AutoSketch server (auto-sketch.vercel.app):". Two
  entries join the list:
  > - at most once an hour, a request for the current list of where things are on skribbl.io's page. It
  >   says nothing about you or your game;
  > - only if you tick "Send an anonymous report when skribbl.io changes": when AutoSketch can't find
  >   its way around skribbl.io's page any more, the names of the parts it couldn't find, the
  >   extension's version and the time, to the hour. At most once a day for each part.
- **"What the server does with them".** New:
  > **The reports** are kept for 30 days and then deleted. They hold no word, name, room or IP address,
  > so nobody can tell who sent one. For the same reason we can't look up or delete a single report.

  The sentences after it stay: with this entry above them, "AutoSketch stores nothing else …" and "There
  are no accounts, cookies, analytics or tracking" are still true.
- **Services:** Upstash "runs the rate-limit counter and stores the reports".
- **"What stays in your browser":** the settings gain "image detail" and "whether to send reports". New:
  > The latest list of where things are on skribbl.io's page, and which missing parts were reported
  > today, in the browser's local extension storage. Neither says anything about you.
- **Limited Use.** The sentence that Chrome's
  [Limited Use rules](https://developer.chrome.com/docs/webstore/program-policies/limited-use) ask for
  is on the page since 2026-12-24 (spec 04 §4). It covers the reports too, so it stays as it is.
- The new date.

**Store listing**
- Privacy paragraph: "AutoSketch sends only the words you are offered and the word you are drawing, to
  its own server, to mark the ones it can draw and to get a drawing, and only while it's on. Images you
  drop or paste stay in your browser. If you tick "Send an anonymous report when skribbl.io changes"
  (off by default), it also tells us which parts of the page it can no longer find. No accounts, no
  analytics."
- Permission `storage`: "…; image detail and whether to send reports; the latest list of selectors from
  the extension's server, and which ones were reported today."
- Host permission for our server: "…, serves the current list of selectors, and takes the reports of
  users who turned them on."
- **Remote code:** "No. All code is in the package. The server returns data only (JSON): drawings, and a
  list of CSS selectors and constants that says where things are on skribbl.io's page. The extension
  checks it against a fixed format and never runs it."
- Data collected: "Only if the user turns it on: when skribbl.io's page has changed, the extension's
  version, the names of the selectors that no longer match, and the time to the hour."

## 9. Code
| File | What |
|---|---|
| `packages/shared/src/selector-set.ts` | the type, `SELECTORS_SCHEMA`, the 15 names, `parseSelectorSet` |
| `packages/shared/src/change-report.ts` | the report's type and its check, for both sides |
| `packages/shared/src/settings.ts`, `messages.ts` | `reportChanges`; `REFRESH_SELECTORS`, `PAGE_CHANGED` |
| `apps/extension/src/skribbl/selectors.ts` | gains `SELECTORS_VERSION` |
| `apps/extension/scripts/write-selectors.ts` | `pnpm --filter extension selectors` |
| `apps/extension/src/skribbl/current-set.ts` | the set in use, and which one fits |
| `apps/extension/src/background/served-selectors.ts`, `change-report.ts` | §3's fetch, §5's sending |
| `apps/api/data/selectors.json`, `app/api/v1/selectors/route.ts` | §1 |
| `apps/api/app/api/v1/report/route.ts`, `lib/reports.ts` | §6, §7 |
| `.github/workflows/skribbl-check.yml` | §7a: the schedule, the token's rights |
| `apps/extension/scripts/check-skribbl.ts` | §7a: the command, `pnpm --filter extension check:skribbl` |
| `apps/extension/scripts/skribbl-check.ts`, `skribbl-browser.ts` | what it fetches, compares and reports; the hidden Chrome |
| `apps/extension/scripts/skribbl-seen.json` | the known hash, and the day it was looked at |

## 10. Tests
- **The check** (`packages/shared`): a good set; each field missing or wrong; each forbidden character;
  extra names ignored.
- **The served file** equals `selectors.ts` and passes the check. The command refuses changed values
  under the same version.
- **A changed page, on the fake page** (spec 06 §2): some of its ids and classes are renamed. The
  built-in set fails, and with a served set that has the new names a turn is detected and drawn. This
  is the test the feature exists for.
- **Which set:** higher, equal and lower version; another schema; a broken selector; swapped between
  turns only; each set failing while the other fits; neither.
- **The hour:** a second ask, a failed try, a restart of the worker, an hour later. OFF: no request.
- **The two limits** of §4.
- **Report, extension:** off by default and then nothing is sent; on, exactly three fields; nothing more
  that day, again the next; a new name the same day; no report when a newer set helped.
- **Report, API** (on `ioredis-mock`, as the rate limit): what is stored is the three fields and nothing
  else; the expiry; the daily maximum; each bad report; no Redis. Reading: no variable, no password, a
  wrong one, the right one.
- **Built extension, hidden Chrome and Edge:** a report reaches a local server, without a CORS question
  before it.
- **The daily check,** against the fake page and a script of ours, never against skribbl.io (Vitest; the
  browser part with `pnpm --filter extension e2e:check-skribbl`):
  - nothing changed: no issue. A selector gone, another script, both: one issue that says so;
  - the same change the next day, also with the issue closed: no second one; another change: another one;
  - the site down, an error page, no `game.js` in the page: the check fails, and no issue;
  - nothing but the two files is asked for, and no socket is opened. In the hidden Chrome, a script that
    tries to reach out in 16 ways isn't heard by a listener on the same computer;
  - the selectors left out are exactly the three of §7a;
  - `--accept` stores the hash and the day, and nothing else.
- **Mutation checks,** as in every milestone.

## 11. Later
- An email when the first report of a day comes in.
- A hint beside "skribbl.io changed" that reports can be turned on.
- Reporting a toolbar control that a drawing didn't find.
