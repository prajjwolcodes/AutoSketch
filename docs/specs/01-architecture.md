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
{ type: "GET_DRAWING"; word: string } → DrawingResponse | { error: string }   // see spec 04
{ type: "STATUS"; status: Status }
// popup → background
{ type: "GET_STATUS" } → Status
```
Settings live in `chrome.storage.sync` under key `settings`. Every context listens to
`chrome.storage.onChanged`; nothing caches settings without listening for changes.
*(T5.1, 2026-12-22.)* The code is `apps/extension/src/settings.ts`:
- `readSettings()`;
- `writeSettings(patch)`, which merges the patch into the stored settings;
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

### Switched ON mid-turn (`lateStart`, spec 02 §2)
When the turn detector reports a turn with `lateStart: true`, draw it only if **both** hold:
1. **The canvas is blank:** about 2,000 pixels sampled on an even grid over the whole canvas are all
   pure white, `rgba(255, 255, 255, 255)`. Read them with one `getImageData(0, 0, width, height)`
   call on the canvas's 2D context; the grid sampling and the white test are a pure function in
   `packages/shared` with unit tests. If the pixels can't be read (no 2D context, `getImageData`
   throws), the canvas counts as not blank. "Blank = pure white" holds because the game fills the
   canvas with `#FFF` whenever it clears it, including when you join a room *(confirmed from
   skribbl.io's code, 2026-12-20)*.
2. **At least 10 s remain:** the `clock` text (spec 02 §1) parses as an integer ≥ 10. Text that
   doesn't parse counts as not enough time.

Otherwise go to LATE_START with status `{ kind: "late-start" }` ("Turned on mid-turn, so I'll draw
next turn") and draw nothing until the turn ends; then IDLE as usual. A turn with `lateStart: false`
never gets this check.

### Implementation (T4.6, 2026-12-22; to confirm)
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
  3. `GET_DRAWING`;
  4. `drawing` at progress 0, shown during the start delay (uniform in `startDelayMs`);
  5. then the plan.

  The plan is made **after** the delay, from the clock at that moment, with `planSchedule`'s default
  500 ms overhead. It uses `speed` and `brush` as they are at that moment. A clock that doesn't
  parse counts as 0 s, so the turn ends as `no-time`.
- **How a turn ends:**
  - `done` when the driver finishes.
  - The turn ending mid-work (fetching, delay or drawing) gives `aborted: turn-ended`. That status
    stays until the next turn.
  - Any other end (`done`, `no-match`, `no-time`, `late-start`, `error`) gives way to `idle` when
    the turn ends.
  - The driver finding the turn over between strokes, before the detector reports it, also gives
    `aborted: turn-ended`.
  - Once a turn's signal has aborted, nothing more is reported for that turn.
- **Errors:**
  - `GET_DRAWING` answers `{ error }` when the server can't be reached, answers HTTP 429/5xx, or
    sends something unexpected. The status is `{ kind: "error", message }` until the turn ends.
  - A missing canvas when the delay ends, or a missing toolbar control, gives the self-check's
    "skribbl.io changed" error.
- **Self-check:** while it reports the page changed, that error stays shown. Other statuses are
  kept, not sent; on recovery the newest one is sent (`idle` if there was none).
- **Not shown yet:** the driver's `wasHidden` (spec 03 §5). It has no `Status` field; the popup task
  (T5.2) can add one.
- **Several skribbl.io tabs:** each tab reports its own status, and the newest report wins.

## Background worker
- On `chrome.commands` `toggle-bot`: flip `settings.enabled`.
- Badge: `ON` with green background when enabled, empty when disabled.
- Session cache: `Map<normalizedWord, DrawingResponse>`, also mirrored to `chrome.storage.session`
  because MV3 workers are killed when idle.

Implementation (T4.6, 2026-12-22; to confirm): `apps/extension/src/background/`.
- **`drawings.ts`, `GET_DRAWING`:**
  - It fetches `${WXT_API_BASE}/api/v1/drawing?word=<encoded>`, with a 10 s timeout and no `lang`
    (the API defaults to English).
  - Replies:
    - 400 → `{ matched: false, word, reason: "no-category" }` (the word is empty or too long, so no
      category can match);
    - 429 → `{ error: "The AutoSketch server is busy; try again in a minute" }`;
    - any other non-OK status → `{ error: "The AutoSketch server answered HTTP <status>" }`;
    - a network failure or timeout → `{ error: "Couldn't reach the AutoSketch server" }`;
    - a body that isn't a `DrawingResponse` → `{ error: "The AutoSketch server sent an unexpected answer" }`.
  - **Cache:** API answers (matches and no-matches) are cached; errors aren't, so the next turn asks
    again. It keeps 100 words and drops the oldest. Session storage is read once per worker start.
    If it can't be read or written, the cache works from memory.
  - **Conflict with spec 03 §6:** spec 03 §6 says repeat turns with the same word look different,
    but the cache answers a repeated word with the same drawing for the rest of the session.
    **To decide:** keep the cache, or cache per turn only.
- **`status.ts`:** the latest `STATUS` is kept in memory and mirrored to session storage under
  `status`. `GET_STATUS` answers `off` if nothing was reported since the browser started.
- **`handler.ts`:** it answers only our three message types and leaves any other message to other
  listeners. Replies use `sendResponse` and return `true`.
