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
{ type: "GET_DRAWING"; word: string } → DrawingResponse   // see spec 04
{ type: "STATUS"; status: Status }
// popup → background
{ type: "GET_STATUS" } → Status
```
Settings live in `chrome.storage.sync` under key `settings`. Every context listens to
`chrome.storage.onChanged`; nothing caches settings without listening for changes.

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

## Background worker
- On `chrome.commands` `toggle-bot`: flip `settings.enabled`.
- Badge: `ON` with green background when enabled, empty when disabled.
- Session cache: `Map<normalizedWord, DrawingResponse>`, also mirrored to `chrome.storage.session`
  because MV3 workers are killed when idle.
