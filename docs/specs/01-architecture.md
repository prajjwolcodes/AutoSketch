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
```
- Leaving any active state cancels in-flight work with one `AbortController` per turn.
- A turn is identified by (word + time the turn started) so the same word in two turns draws twice.

## Background worker
- On `chrome.commands` `toggle-bot`: flip `settings.enabled`.
- Badge: `ON` with green background when enabled, empty when disabled.
- Session cache: `Map<normalizedWord, DrawingResponse>`, also mirrored to `chrome.storage.session`
  because MV3 workers are killed when idle.
