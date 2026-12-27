# Spec 01 — Architecture

## Components
| Component | Location | Runs in | Responsibility |
|---|---|---|---|
| Content script | `apps/extension/src/entrypoints/skribbl.content.ts` | skribbl.io page, isolated world | Turn detection, drawing, status reporting |
| Main-world shim | `apps/extension/src/entrypoints/pointer-shim.content.ts` (`world: "MAIN"`, `runAt: "document_start"`) | skribbl.io page, main world | Make `setPointerCapture`/`releasePointerCapture` tolerate synthetic pointer ids |
| Background | `apps/extension/src/entrypoints/background.ts` | MV3 service worker | Badge, keyboard command, API fetch + cache, relays status |
| Popup | `apps/extension/src/entrypoints/popup/` | Extension popup | Switch, status, settings, About |
| Shared lib | `packages/shared/src/` | Both apps | Types, `normalizeWord`, `fitStrokes`, `simplify`, `planSchedule` |
| API | `apps/api/` | Vercel | Word → category resolution, serve drawings |
| Data pipeline | `scripts/quickdraw/` | Dev machine / CI | Build `apps/api/public/data/` |

*(M11, 2026-12-27)* Rich drawings: the background worker composes a word's scene from its recipe, and the
content script draws it with colors and fills (spec 11 §10).

## Why the API fetch happens in the background worker
Content scripts are subject to the page's CORS context. The background worker fetches with the
extension's host permission for the API origin, so the API only needs to allow requests from the
extension origin.

## Message contracts (`packages/shared/src/messages.ts`)
```ts
type Settings = {
  enabled: boolean;            // master switch, default false
  speed: "fast" | "natural";   // default "fast"
  brush: "auto" | 4 | 10 | 20 | 32 | 40;  // default "auto"
  startDelayMs: [number, number];          // default [1000, 2500]
  stopWhenUserDraws: boolean;  // default true
  imageDetail: "low" | "medium" | "high";  // default "medium"; v1.3, spec 09 §7
  drawingStyle: "simple" | "rich";         // default "rich"; M11, spec 11 §10
};

type Status =
  | { kind: "off" }
  | { kind: "idle" }                       // ON, not my turn
  | { kind: "fetching"; word: string }
  | { kind: "drawing"; word: string; progress: number } // 0..1
  | { kind: "done"; word: string }
  | { kind: "no-match"; word: string }
  | { kind: "no-time"; word: string }      // the plan is empty: too little time left
  | { kind: "late-start" }                 // switched ON mid-turn; drawing next turn
  | { kind: "aborted"; reason: "switched-off" | "user-drew" | "turn-ended" }
  | { kind: "error"; message: string };    // incl. "skribbl.io changed" self-check

// content → background
{ type: "GET_DRAWING"; word: string; another?: true; scene?: SceneRequest } → GetDrawingReply   // TurnDrawing | no-match | { error }; see spec 04
{ type: "STATUS"; status: Status }
{ type: "RESOLVE_WORDS"; words: string[] } → ResolveReply   // v1.1, spec 07 §5 (T8.5)
// popup → background
{ type: "GET_STATUS" } → Status
{ type: "CLEAR_MISSED_WORDS" } → { ok: true } | { error: string }   // v1.1, spec 07 §7 (T8.6)
// background → content, in the tab the shortcut was pressed in (tabs.sendMessage)
{ type: "DRAW_ANOTHER" }   // v1.2, no reply
```
*(M11)* `SceneRequest` is `{ width, height, brush, alone? }`: the canvas's size in its own pixels (or that of the
half that a Combination word's part gets), the subject's brush, and `alone` for such a part. It is only sent
with `drawingStyle: "rich"`. `TurnDrawing` then has `scene: { width, height, steps }` if the picture has a
recipe. Its `drawing` is always there, as what is drawn if the scene can't be.

*(v1.3, planned)* A setting, `reportChanges` (spec 10 §5), and two messages from the content script,
`REFRESH_SELECTORS` (spec 10 §3) and `PAGE_CHANGED` (spec 10 §5).

Settings live in `chrome.storage.sync` under key `settings`. Every context listens to
`chrome.storage.onChanged`; nothing caches settings without listening for changes.
*(T5.1, 2026-12-22.)* The code is `apps/extension/src/settings.ts`:
- `readSettings()`;
- `writeSettings(patch)`, which merges the patch into the stored settings. Writes from one context
  run one after another *(T5.2)*, so two changes made at once (two popup controls, a double click)
  both land;
- `watchSettings(listener)`, which returns a function that stops it.

Every value read goes through `sanitizeSettings` (`packages/shared`). It fills each missing or
invalid field with its `DEFAULT_SETTINGS` value. A valid `startDelayMs` has `0 ≤ min ≤ max ≤ 60000`.

## Content-script state machine
```
OFF ──enable──▶ IDLE ──myTurnDetected(word)──▶ FETCHING ──drawing──▶ WAIT_DELAY ──▶ DRAWING ──▶ DONE
 ▲               ▲  ◀──────────── turnEnded / disable / userDrew (from any active state) ──────────┘
 └──disable──────┘                 FETCHING ──no match──▶ NO_MATCH (until turn ends)
                                   FETCHING ──drawing, empty plan──▶ NO_TIME (until turn ends)
                 IDLE ──myTurnDetected(lateStart, fails the check below)──▶ LATE_START (until turn ends)
```
- **Not enough time:** if `planSchedule` (spec 03 §3) returns an empty plan, nothing fits in the
  time left, even simplified and with strokes dropped. Status `{ kind: "no-time", word }`
  ("Not enough time to draw 'X'"), nothing is drawn until the turn ends, then IDLE.
- Leaving any active state cancels in-flight work with one `AbortController` per turn.
- A turn is identified by (word + time the turn started) so the same word in two turns draws twice.
- *(v1.3, T10.3)* In NO_MATCH, an image that the user drops or pastes is drawn (spec 09 §6).

### Switched ON mid-turn (`lateStart`, spec 02 §2)
When the turn detector reports a turn with `lateStart: true`, draw it only if **both** hold:
1. **The canvas is blank:** about 2,000 pixels sampled on an even grid over the whole canvas are all
   white, or nearly: each channel, alpha too, is at least 250 of 255 (`NEAR_WHITE`). Read them with one
   `getImageData(0, 0, width, height)` call on the canvas's 2D context; the grid sampling and the white test are a pure function in
   `packages/shared` with unit tests. If the pixels can't be read (no 2D context, `getImageData`
   throws), the canvas counts as not blank. "Blank = white" holds because the game fills the
   canvas with `#FFF` whenever it clears it, including when you join a room *(confirmed from
   skribbl.io's code, 2026-12-20)*. *Nearly* white, because Brave changes what an extension reads from a
   canvas, against tracking: on a blank one, 256 of the 1.9 million channels were 254 *(measured in Brave
   159, 2026-12-27; until then this check asked for pure white, and AutoSketch waited for the next turn)*.
2. **At least 10 s remain:** the `clock` text (spec 02 §1) parses as an integer ≥ 10. Text that
   doesn't parse counts as not enough time.

Otherwise go to LATE_START with status `{ kind: "late-start" }` ("Turned on mid-turn, so I'll draw
next turn") and draw nothing until the turn ends; then IDLE as usual. A turn with `lateStart: false`
never gets this check.

### Implementation (T4.6, 2026-12-22; approved)
`apps/extension/src/content/controller.ts`, `createController(...)`, started by
`entrypoints/skribbl.content.ts`.
- **Start-up:** it subscribes to settings changes first, then reads the settings. A change that
  arrives during the read wins. While OFF it reports nothing, not even `off`: no observers, no
  timers, no messages.
- **Switching:**
  - ON reports `idle`, then starts the turn detector and the self-check.
  - OFF stops them, aborts the turn's work and reports `off`, not `aborted: switched-off`. The
    switch already shows that it's off.
  - The content script's `ctx.onInvalidated` (extension reloaded or updated) stops everything and
    reports nothing.
- **A turn, in order:**
  1. the `lateStart` check;
  2. `fetching`;
  3. `GET_DRAWING`; *(v1.1)* for a Combination word (`first+second`), one per part, sent together,
     and both drawn side by side (spec 07 §6); *(M11)* with `scene`, unless the drawing style is Simple;
  4. `drawing` at progress 0, shown during the start delay (uniform in `startDelayMs`);
  5. then the plan.

  The plan is made **after** the delay, from the clock at that moment, with `planSchedule`'s default
  500 ms overhead. It uses `speed` and `brush` as they are at that moment. A clock that doesn't
  parse counts as 0 s, so the turn ends as `no-time`.
  - *(M11)* If the reply has a scene, its steps are planned (`planScene`, spec 11 §7). The outline is drawn
    instead if the style is Simple by then, the canvas has another size than the scene was composed for, or
    the toolbar lacks a color, size or tool that it needs. In a Combination turn with one scene, the other
    part is an outline in its half.
- **How a turn ends:**
  - `done` when the driver finishes.
  - The turn ending mid-work (fetching, delay or drawing) gives `aborted: turn-ended`. That status
    stays until the next turn.
  - Any other end (`done`, `no-match`, `no-time`, `late-start`, `error`) gives way to `idle` when
    the turn ends.
  - The driver finding the turn over between strokes, before the detector reports it, also gives
    `aborted: turn-ended`.
  - *(T5.4)* The user pressing on the canvas (`stopWhenUserDraws`, spec 02 §7) gives
    `aborted: user-drew`, which stays until the next turn.
  - Once a turn's signal has aborted, nothing more is reported for that turn.
- **Errors:**
  - `GET_DRAWING` answers `{ error }` when the server can't be reached, answers HTTP 429/5xx, or
    sends something unexpected. The status is `{ kind: "error", message }` until the turn ends.
  - A missing canvas when the delay ends, or a missing toolbar control, gives the self-check's
    "skribbl.io changed" error.
  - *(T5.4)* Anything else that throws during a turn (a bug) gives
    `{ kind: "error", message: "AutoSketch hit an error: <reason>" }` until the turn ends, instead
    of an unhandled rejection (PRD NFR2).
  - *(T6.1, 2026-12-22)* **Errors in the page's callbacks** go to the same place. These are the
    turn detector's observer, the self-check's timer, the canvas `pointerdown` listener and the
    settings listener (`src/contain.ts`, `contain(fn, onError)`). The controller's `fail`:
    - stops the turn's work, if a turn is under way;
    - reports `{ kind: "error", message: "AutoSketch hit an error: <reason>" }`, sent once while
      it stays the same;
    - leaves the content script running. Nothing is thrown into the page.
  - *(T6.1)* **After the extension is reloaded or updated**, the old copy in an open tab can no
    longer message the background: Chrome throws "Extension context invalidated" at once.
    `content/background-link.ts` checks `ctx.isInvalid` first:
    - `GET_DRAWING` answers `{ error: "AutoSketch was updated or reloaded: reload skribbl.io to use
      it again" }`;
    - `STATUS` is dropped.

    `ctx.onInvalidated` stops the controller in a microtask, after the callback that noticed it.
  - *(T6.1)* If the settings can't be read at start, the content script stays OFF.
- **Self-check:** while it reports the page changed, that error stays shown. Other statuses are
  kept, not sent; on recovery the newest one is sent (`idle` if there was none).

### Draw another *(v1.2, T9.2)*
The button (spec 05 §5) and the `draw-another` shortcut do the same thing. The controller offers
it **from the moment it starts to draw** (a plan that isn't empty) **until the turn ends**, also
after `done` and after `aborted: user-drew`. It goes away when the turn ends, the switch goes OFF,
the content script stops, on an unexpected error and on "skribbl.io changed". It stays after a press
whose request failed (step 4), so you can try again. It is never offered for `no-match`, `no-time`
or `late-start`, nor when the page has no Clear control (spec 02 §6a).

**A press:**
1. Is ignored while an earlier press is still being answered, and for 1 s after one that was
   accepted (`ANOTHER_MIN_GAP_MS`), so a double click doesn't skip a drawing.
2. Does nothing if the word has only one drawing (`choices` below).
3. With under 10 s on the clock (`LATE_START_MIN_SECONDS`, as for a late start), the canvas is
   left alone and the button says so.
4. Asks the background with `another: true`; for a Combination word, both parts, together. An
   error reply gives the `error` status and leaves the canvas alone. If the turn ended while
   waiting, or the user pressed on the canvas (with "Stop when I draw" on), the press is dropped.
5. Plans the drawing first. An empty plan leaves the canvas alone, as in 3.
6. Aborts the run under way, if any. The driver releases our pointer inside `abort()` (spec 03
   §5). Nothing is reported for that abort.
7. Clicks the game's Clear control (spec 02 §6a), then checks that the canvas is blank. If it can
   be read and isn't, the status is the self-check's "skribbl.io changed" and nothing is drawn: a
   second picture over the first would be unreadable.
8. Draws at once, with no start delay: `drawing` from progress 0, then `done`. From here on it is
   a run like the first one: the turn's end, the switch and the user's press stop it the same way.

- **`choices`** in the `GET_DRAWING` reply is how many drawings the word has *(M11: for Rich, how many
  pictures; a scene that isn't of one of the word's drawings is one more)*. A Combination turn has
  another one to draw if either part has; a part with only one is drawn again.
- **Runs:** each drawing of a turn has its own `AbortController`, so a late result of an aborted run
  can't touch the next one.
- **While OFF** there is no button and no message listener: the content script listens for
  `DRAW_ANOTHER` only between switching ON and OFF.
- **Moved to the v2 backlog (2026-12-22):** showing the driver's `wasHidden` (spec 03 §5), and a
  status per tab when several skribbl.io tabs are open (today the newest report wins).

## Background worker
- On `chrome.commands` `toggle-bot`: flip `settings.enabled`.
- *(v1.2, T9.2)* On `draw-another`: send `{ type: "DRAW_ANOTHER" }` to the tab the command came
  with (`onCommand`'s second argument). No tab, or a tab without our content script listening
  (another site, or the switch is OFF): nothing happens. No permission is needed.
- Badge: `ON` with green background when enabled, empty when disabled.
- Session cache *(changed 2026-12-22)*: every drawing of each category seen, fetched once with
  `all=1` (spec 04 §4), and each word's category. Each turn picks a drawing not used yet (spec 03
  §6). Mirrored to `chrome.storage.session` because MV3 workers are killed when idle.
- *(2026-12-27)* **The cache is only good for the data it came from.** `data-version.ts`
  (`createDataVersion`) asks `GET /api/health` for the hashes of the Quick, Draw! data, the icons and the
  scenes. If they aren't those that the cache was filled from, the whole cache is emptied, and the word is
  asked for again. So a drawing that is taken out of the data is gone from an open browser too, with the
  next word that comes up.
  - **When:** before a turn's drawing, and before the offered words are looked up. An answer counts for 30 s
    (`VERSION_FRESH_MS`), so the turn after a word choice asks nothing more. "Draw another" doesn't ask: it
    goes through the pictures that the turn started with.
  - **If it can't be asked** (offline, an error, over 3 s), the cache is used as it is.
  - **The browser's own copy is never used:** `/drawing` and `/resolve` are fetched with
    `cache: "no-cache"`, `/api/health` with `"no-store"`.
  - The hashes are kept in session storage under `drawing-version` and `resolve-version`, one for each of the
    two caches below. A cache without one, from before this, is emptied too.
  - Only words that come up while the switch is ON cause a request, as before. It carries no word.

Implementation (T4.6, 2026-12-22; approved; cache changed the same day): `apps/extension/src/background/`.
- **`drawings.ts`, `GET_DRAWING`:**
  - It fetches `${WXT_API_BASE}/api/v1/drawing?word=<encoded>&all=1&scene=1` for a word it hasn't seen,
    with a 10 s timeout and no `lang` (the API defaults to English). It answers the content script
    with one drawing, as a `TurnDrawing`: the API's match fields, plus `source`, read from the
    category (`icons:<key>` is an icon). *(Changed 2026-12-23, T8.9: until then the reply was the
    API's `DrawingResponse`, which now also carries an icon match's `set`; the cache keeps only
    each category's `attribution` string, so the reply has its own type.)*
  - Replies:
    - 400 → `{ matched: false, word, reason: "no-category" }` (the word is empty or too long, so no
      category can match);
    - 429 → `{ error: "The AutoSketch server is busy; try again in a minute" }`;
    - any other non-OK status → `{ error: "The AutoSketch server answered HTTP <status>" }`;
    - a network failure or timeout → `{ error: "Couldn't reach the AutoSketch server" }`;
    - a body that isn't an `AllDrawingsResponse` (including one without drawings) → `{ error: "The AutoSketch server sent an unexpected answer" }`.
  - **What is cached:**
    - Every word gets its own entry: its category and `via`, or its no-match reason. A word is
      looked up by `normalizeWord`. A no-match echoes the word as asked each time.
    - Each category's drawings and attribution are kept, with which drawings are unused in the
      current round (spec 03 §6). *(v1.2)* An icon category keeps the word's `others` (spec 04 §4)
      after its first drawing, in order, each with its own set's attribution.
    - *(M11)* Each word's recipes and their parts, as the API sent them. They are asked for with Simple
      drawings too, so switching to Rich needs no new request. A recipe that doesn't pass the check
      (`parseRecipe`) is left out.
    - Errors aren't cached, so the next turn asks again.
  - **When a new word comes up:** it is fetched once with `all=1`, even if its category is already
    cached (only the API can resolve a word). The cached category keeps its drawings and its round.
  - **Limits:** 100 categories (about 10 KB each), 500 words, and *(M11)* the recipes of 100 words, the oldest
    dropped first. Dropping a category or a word's recipes drops the word.
  - **Session mirror:** four keys.
    - `drawing-version`, above.
    - *(M11)* `drawing-scenes` holds the recipes and is written only when a word with some is added.
    - `drawing-categories` holds the drawings and is written only when a category is added.
    - `drawing-picks` holds the words, and for each category the pictures used in this round and the last
      one, by drawing id *(M11: ids of the used ones; until then numbers of the unused ones)*. It is
      written on every turn.
    - It is read once per worker start, and checked entry by entry: invalid entries are left out,
      and invalid picks start the round over.
    - If storage fails, the cache works from memory.
- *(M11)* **`scene.ts`:** reads the recipes in an answer or the mirror, and composes the scene for the
  canvas that the content script named (`composeTurnScene`). Any error in it gives no scene, so the word is
  drawn as an outline.
- **`status.ts`:** the latest `STATUS` is kept in memory and mirrored to session storage under
  `status`. `GET_STATUS` answers `off` if nothing was reported since the browser started.
- *(v1.1, T8.5, 2026-12-23)* **`resolve.ts`, `RESOLVE_WORDS`** (spec 07 §5): which offered words are
  drawable.
  - First from the drawing cache's words (`DrawingSource.known`, by `normalizeWord`), then from its
    own session cache, then one `GET /api/v1/resolve` for the rest (10 words a request), with
    `GET_DRAWING`'s timeout and error texts (`API_ERRORS` in `drawings.ts`).
  - A word with no letters or digits, or over 64 characters, is answered "not drawable" without
    asking: the API couldn't match it.
  - The API's results must be for exactly the words sent, in order; anything else is "an
    unexpected answer". Errors aren't cached.
  - Cache: 500 words, the oldest dropped first, for the API's data as it is now (above), mirrored under `resolve-words` as
    `[word, { drawable, source }][]` (an array keeps the order) and read once per worker start.
- *(v1.1, T8.6)* **`missed.ts`:** the missed-words list in `chrome.storage.local` (spec 07 §7). The
  handler records a `GET_DRAWING` answered `no-category` as a turn word, and each `RESOLVE_WORDS`
  result that isn't drawable as an offered word; never a word with `+`. `CLEAR_MISSED_WORDS`
  empties it.
- **`handler.ts`:** it answers only our five message types and leaves any other message to other
  listeners. Replies use `sendResponse` and return `true`. A `RESOLVE_WORDS` that throws answers
  `{ error: "AutoSketch couldn't check the words: <reason>" }`.
- *(T6.1, 2026-12-22)* **Errors:**
  - If the keyboard command's write fails, the status becomes `{ kind: "error", message:
    "AutoSketch couldn't switch on or off: <reason>" }`, so the popup shows it.
  - If the settings can't be read when the worker starts, the badge and icon stay as the manifest
    has them (empty, grey) until the next change.
  - A welcome tab that fails to open is dropped.
  - No promise is left to reject unhandled.

Implementation of the switch (T5.3, T5.5, 2026-12-22): `src/background/switch.ts`, wired in
`entrypoints/background.ts`.
- **Badge and icon** follow `settings.enabled` through `watchSettings`, and are set again on every
  worker start from the stored settings (a change during that read wins). Icons are
  `icon/<size>.png` (green) and `icon-off/<size>.png` (grey) at 16/32/48/128 px, drawn by
  `apps/extension/scripts/make-icons.ts` (`pnpm --filter extension icons`). Failures of the
  `action` calls are dropped; the next change sets them again.
- **OFF also sets the status to `off`.** With no skribbl.io tab open, no content script reports
  it, and the popup would otherwise keep showing the last turn.
- **`toggle-bot`** reads the settings and writes `enabled: !enabled`. Other commands are ignored.
- **On install** (`runtime.onInstalled`, reason `install` only, not updates) it opens
  `welcome.html` in a new tab. The switch stays at its default, OFF.
