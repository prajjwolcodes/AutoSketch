# Spec 02 — skribbl.io integration

Observed from skribbl.io's client script `https://skribbl.io/js/game.js` on 2026-12-18.
This describes behavior only. **Do not copy their code.** Re-verify against the live site at the
start of M3 and whenever the self-check fails.

## 1. Selectors (put ALL of these in `apps/extension/src/skribbl/selectors.ts`)
| Name | Selector | Meaning |
|---|---|---|
| `wrapper` | `#game-wrapper` | Has class `toolbar-hidden` whenever you are NOT the drawer |
| `wordContainer` | `#game-word` | Holds `wordDescription` and `wordText`; observed for turn detection (§2), checked by the self-check (§8) |
| `wordDescription` | `#game-word .description` | "DRAW THIS" for the drawer (text is translated, so don't rely on it) |
| `wordText` | `#game-word .word` | The word; visible (`display` not `none`) only for the drawer |
| `canvas` | `#game-canvas canvas` | The drawing canvas |
| `clock` | `#game-clock .text` | Seconds left in the current phase |
| `toolbar` | `#game-toolbar` | Drawing toolbar |
| `tools` | `#game-toolbar .toolbar-group-tools .tool` | Index 0 = Brush, 1 = Fill (listen on `click`) |
| `colors` | `#game-toolbar .colors .color` | Palette swatches; select primary with `pointerdown`, `button: 0` |
| `sizes` | `#game-toolbar .sizes .size` | Brush presets in order 4, 10, 20, 32, 40 (listen on `click`) |
| `gameRoot` | `#game` | Visible (`display: flex`) while in a room |

## 2. Turn detection
"My turn to draw" is true when **all** hold:
1. `gameRoot` is displayed.
2. `wrapper` does **not** have class `toolbar-hidden`.
3. `wordText` is displayed and its trimmed text is non-empty.

Implementation: one `MutationObserver` on `#game-wrapper` (attributes: `class`) and on `#game-word`
(subtree, childList, characterData, attributes `style`). Debounce 50 ms and re-check the three
conditions. Only observe while the switch is ON.

**Turn ended:** `wrapper` gains `toolbar-hidden`. The game re-adds this class on *every* state
change and removes it only for the drawer during drawing, so this is a reliable stop signal.

**Word notes:**
- The word may contain spaces (multi-word) or hyphens.
- Hidden and Combination word modes still show the full word to the drawer.

## 3. Coordinate mapping
The game converts a pointer position to canvas pixels as:
```
canvasX = floor((clientX - rect.left) / rect.width  * canvas.width)
canvasY = floor((clientY - rect.top)  / rect.height * canvas.height)
```
where `rect = canvas.getBoundingClientRect()`. To hit canvas pixel (x, y) we send:
```
clientX = rect.left + (x + 0.5) / canvas.width  * rect.width
clientY = rect.top  + (y + 0.5) / canvas.height * rect.height
```
Read `canvas.width/height` at runtime; never hard-code the canvas size. Re-read `rect` per stroke
(the page can scroll or resize).

## 4. Input events
The game listens on the canvas for `pointerdown`, `pointermove`, `pointerup`, `pointercancel`.
- It tracks one active pointer id; a `pointerdown` is ignored while another pointer is active.
- `pointerdown` calls `canvas.setPointerCapture(e.pointerId)`. **For a synthetic event this throws**
  (no active pointer with that id), which aborts the game's handler before it draws.
  → The main-world shim wraps `Element.prototype.setPointerCapture` and `releasePointerCapture`
  in try/catch **only for pointer ids ≥ 9000** (our reserved range) and otherwise calls through
  unchanged. The shim must be installed at `document_start` in the MAIN world.
- Buttons: `button: 0` draws with the primary color.
- Pressure is used only when `pointerType === "pen"`. We send `pointerType: "mouse"`.
- `pointerup` marks an undo checkpoint (one checkpoint per stroke is fine).
- **Throttle:** the game drops a `pointermove` that arrives less than 1000/90 ms (≈ 11.1 ms) after
  the last accepted one. Our minimum gap is **13 ms**.

Event template (dispatch on the canvas element, `bubbles: true, cancelable: true, composed: true`):
```ts
new PointerEvent(type, {
  pointerId: 9001, pointerType: "mouse", isPrimary: true,
  button: type === "pointermove" ? -1 : 0,
  buttons: type === "pointerup" ? 0 : 1,
  clientX, clientY, pressure: type === "pointerup" ? 0 : 0.5,
});
```
The game does not currently check `event.isTrusted`. If it starts to, synthetic input stops working
(see PRD risks).

## 5. What the game does with our input
Each accepted move becomes a brush command (segment from the previous point to this one) that the
game draws locally and queues. The game sends at most 8 commands per 50 ms (160/s) to the server.
Our pacing (≤ 77/s) stays below that, so the queue never grows.

## 6. Selecting tool, color and size
Before the first stroke:
1. Brush: dispatch `click` on `tools[0]`.
2. Black: find the `colors` element whose computed `backgroundColor` is `rgb(0, 0, 0)` and dispatch
   `pointerdown` with `button: 0` (falls back to `click`).
3. Size: dispatch `click` on `sizes[i]` for the chosen preset.
Don't use the game's hotkeys; users can rebind them.

## 7. Detecting the user drawing
Listen (capture phase) for `pointerdown` on the canvas with `isTrusted === true`. If seen while
DRAWING and `stopWhenUserDraws` is true → abort. Our abort always sends `pointerup` for our pointer
first so the game releases it.

## 8. Self-check
When the content script starts with the switch ON, check that `canvas`, `wrapper` and `#game-word`
exist (once the user is in a room). If `#game` is visible but any is missing for 5 s →
status `{kind:"error", message:"skribbl.io changed — AutoSketch needs an update"}`.
