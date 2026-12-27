# Spec 02 — skribbl.io integration

Observed from skribbl.io's client script `https://skribbl.io/js/game.js` on 2026-12-18.
This describes behavior only. **Do not copy their code.** Re-verify against the live site at the
start of M3, whenever the self-check fails, and when the daily check (spec 10 §7a) opens an issue.
Points marked *(confirmed from code)* were re-checked against the game's code on 2026-12-19 after the
fake page (spec 06 §2) had to pick a reading.
Points marked *(seen live 2026-12-21)* were checked on the live site by the smoke test
(`apps/extension/e2e/live-smoke.ts`, T3.1: two players in a private room, Chrome 159).

## 1. Selectors (put ALL of these in `apps/extension/src/skribbl/selectors.ts`)
| Name | Selector | Meaning |
|---|---|---|
| `wrapper` | `#game-wrapper` | Has class `toolbar-hidden` whenever you are NOT the drawer |
| `wordContainer` | `#game-word` | Holds `wordDescription` and `wordText`; observed for turn detection (§2), checked by the self-check (§8) |
| `wordDescription` | `#game-word .description` | "DRAW THIS" for the drawer (text is translated, so don't rely on it) |
| `wordText` | `#game-word .word` | The word; visible (`display` not `none`) only for the drawer |
| `canvas` | `#game-canvas canvas` | The drawing canvas |
| `clock` | `#game-clock .text` | Seconds left in the current phase |
| `gameBar` | `#game-bar` | *(v1.2)* The white bar above the canvas: clock, round, word, settings gear. Our "Draw another" button goes in it (spec 05 §5) |
| `toolbar` | `#game-toolbar` | Drawing toolbar |
| `tools` | `#game-toolbar .toolbar-group-tools .tool` | Index 0 = Brush, 1 = Fill (listen on `click`) |
| `colors` | `#game-toolbar .colors .color` | Palette swatches; select primary with `pointerdown`, `button: 0` |
| `sizes` | `#game-toolbar .sizes .size` | Brush presets in order 4, 10, 20, 32, 40 (listen on `click`) |
| `actions` | `#game-toolbar .toolbar-group-actions .tool` | *(v1.2)* Index 0 = Undo, 1 = Clear (listen on `click`), §6a |
| `gameRoot` | `#game` | Visible (`display: flex`) while in a room |
| `wordChoices` | `#game-canvas .overlay-content .words` | The box of words offered to the drawer (spec 07 §2). Always in the page; `display: none` unless it has class `show` |
| `wordChoice` | `#game-canvas .overlay-content .words .word` | One offered word: a `div` whose text is the word. Read and marked by the highlight (spec 07 §4), never clicked |

*(Seen live 2026-12-21)*: in a room every selector above matched on both players' pages: `tools` 2,
`colors` 26 (black among them), `sizes` 5. The toolbar shows only **one** size button, so the 5
`sizes` are probably inside a picker that it opens. Clicking a preset that isn't shown still selects
it *(seen live 2026-12-22, §6)*.

*(M8, T8.4, 2026-12-23)*: `wordChoices` and `wordChoice` are the choose phase's, seen live on
2026-12-22 (spec 07 §2). `LOBBY_SELECTORS.wordChoice` (§9) is the same element, written shorter, for
the smoke test's click.

*(v1.3, planned)* These selectors, and the game constants beside them in `selectors.ts`, can then be
updated from our API between two versions of the extension (spec 10).

*(v1.3, T10.9)* A job on GitHub tries every selector of this section and §9 on skribbl.io's page once a
day, but for the three it can't find there, and tells us when `game.js` is another one (spec 10 §7a).

## 2. Turn detection
"My turn to draw" is true when **all** hold:
1. `gameRoot` is displayed.
2. `wrapper` does **not** have class `toolbar-hidden`.
3. `wordText` is displayed and its trimmed text is non-empty.

*(Seen live 2026-12-21)*: when the drawer's turn started, all three held for the drawer (description
"DRAW THIS", word "Black Friday"). For the guesser, `wrapper` had `toolbar-hidden` and `wordText` was
hidden and empty (description "GUESS THIS"). The end of the turn wasn't observed.

Implementation: one `MutationObserver` on `#game-wrapper` (attributes: `class`) and on `#game-word`
(subtree, childList, characterData, attributes `style`). Debounce 50 ms and re-check the three
conditions. Only observe while the switch is ON.

**Turn ended:** `wrapper` gains `toolbar-hidden`. The game re-adds this class on *every* state
change and removes it only for the drawer during drawing, so this is a reliable stop signal.

**Word notes:**
- The word may contain spaces (multi-word) or hyphens.
- Hidden word mode still shows the full word to the drawer.
- **Combination mode** shows the drawer the two chosen words joined by `+`, no spaces around it:
  `eye+baseball bat` *(seen live 2026-12-22, spec 07 §2; this note used to say "the full word")*.
  v1 resolves that to the wrong thing; v1.1 splits it and draws both words side by side, or nothing
  (spec 07 §6).
- When the turn ends the word's text stays in `wordText`; only its `display` changes *(confirmed
  from code)*. So condition 3 must check `display`, not just the text.

**Detector behavior** (`apps/extension/src/skribbl/turn-detector.ts`, T3.4; where the text above is
silent these are our decisions, approved 2026-12-19):
- A turn is `{ word, startedAt, lateStart }` (spec 01: word + start time). `lateStart` is true when
  the turn was already under way when observing began (switched ON mid-turn, spec 05 §3).
- Turn start is debounced: 50 ms with no observed mutation, then all three conditions must hold.
- Turn end is **not** debounced when `wrapper` gains `toolbar-hidden`: it fires in the same
  observer callback, so the driver can stop within 50 ms (FR4, spec 06 §2 test 3). If a condition
  fails some other way (word hidden or emptied, `gameRoot` hidden) the turn ends at the next
  debounced check.
- If the debounced check finds a different word while still drawing, the old turn ends and a new
  one starts.
- If `wrapper` or `wordContainer` doesn't exist yet when observing begins, the detector watches the
  document (`childList`, `subtree`) until both exist, then observes them as above.
- Stopping (switch OFF) disconnects everything and forgets the turn without a turn-ended event; the
  caller aborts with reason `switched-off`.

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

*(Seen live 2026-12-21)*: the canvas was 800×600 shown at 672×504 (1200×800 window). A 60-point
circle sent with this mapping inked every target pixel, within 2 px, on both players' canvases.

## 4. Input events
The game listens on the canvas for `pointerdown`, `pointermove`, `pointerup`, `pointercancel`.
- It tracks one active pointer id; a `pointerdown` is ignored while another pointer is active, until
  that pointer's `pointerup` or `pointercancel` *(confirmed from code)*. A pointer still down when the
  turn ends therefore blocks every `pointerdown` in the next turn until it is released.
- `pointerdown` calls `canvas.setPointerCapture(e.pointerId)`. **For a synthetic event this throws**
  (no active pointer with that id), which aborts the game's handler before it draws.
- With the brush, `pointerdown` draws a dot at once: a brush command from the point to itself
  *(confirmed from code)*.
  → The main-world shim wraps `Element.prototype.setPointerCapture` and `releasePointerCapture`
  in try/catch **only for pointer ids ≥ 9000** (our reserved range) and otherwise calls through
  unchanged. The shim must be installed at `document_start` in the MAIN world.

  *(Seen live 2026-12-21)*:
  - **With the shim:** synthetic events with pointer id 9001 (`isTrusted` false) drew the circle, and
    it reached the other player.
  - **Without it** (a control tap with id 4242, which the shim passes through): `setPointerCapture`
    threw `NotFoundError` out of the game's `pointerdown` handler and no dot was drawn. On the
    `pointerup`, `releasePointerCapture` threw `NotFoundError` too, so the `pointerup` handler calls it.
  - **Install time:** the shim worked even though it was installed after the page had loaded, so the
    game looks the methods up on every call. The extension still installs it at `document_start`.

  Implementation (T4.3):
  - **Files:** `apps/extension/src/skribbl/pointer-shim.ts` (`installPointerCaptureShim`), run by
    `src/entrypoints/pointer-shim.content.ts`.
  - **What it does:** for ids ≥ `RESERVED_POINTER_IDS_FROM` (9000) it still calls the browser's
    method, so a real capture would happen, but swallows the error. Other ids pass straight through,
    errors included. Every event we send uses `SYNTHETIC_POINTER_ID` (9001).
  - *(T6.1, 2026-12-22)* **Arguments are passed on exactly as given.** A call that isn't ours (no
    argument, a string, an id below 9000) throws or succeeds as the browser's own method would. If
    the shim can't be installed, `pointer-shim.content.ts` leaves the page as it is: the bot's
    strokes then don't draw, but nothing is thrown in the page's world.
  - **Wraps once:** wrappers carry the marker `Symbol.for("autosketch.pointer-capture-shim")`, so a
    second copy of the script (after an extension update) wraps nothing.
  - **It doesn't follow the switch.** Content scripts are fixed in the manifest. While OFF it changes
    no behavior, because no synthetic pointers are sent.
  - **The page can see it:** the marker and the non-native wrapper are visible from the page's world.
    Nothing hides the extension's presence.
- Buttons: `button: 0` draws with the primary color.
- Pressure is used only when `pointerType === "pen"`. We send `pointerType: "mouse"`.
- `pointerup` marks an undo checkpoint (one checkpoint per stroke is fine).
- **Throttle:** the game drops a `pointermove` that arrives less than 1000/90 ms (≈ 11.1 ms) after
  the last accepted one. Our minimum gap is **13 ms**. A `pointerdown` (or its dot) does not reset
  this timer: only accepted moves do *(confirmed from code)*.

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
Each brush `pointerdown` becomes a dot (a command from the point to itself, §4) and each accepted
move a brush command (segment from the previous point to this one); the game draws them locally
and queues them. The game sends at most 8 commands per 50 ms (160/s) to the server.
Our pacing (≤ 77/s) stays below that, so the queue never grows.

*(Seen live 2026-12-21)*: 60 moves 13 ms apart (890 ms in all) showed up identically on the
guesser's canvas, checked 5 s later. Whether any move was dropped by the throttle (§4) can't be told
from the pixels: a dropped point on that circle would move the line by about 1 px.

## 5a. What the brush and the fill leave on the canvas *(M11, 2026-12-24)*
Read from the game's code, described in our own words. Our copy of it is
`packages/shared/src/scene/game-canvas.ts`.
- **Where:** a pointer position becomes a canvas pixel by rounding down.
- **The brush** leaves a round spot of full color, without smoothed edges. For size `n`, with `r` half
  of `n` rounded down, it is every pixel whose distance to the middle is less than `r`. So the presets
  4, 10, 20, 32 and 40 give lines 3, 9, 19, 31 and 39 pixels wide.
- **A press** leaves one spot. **A move** leaves a spot at every pixel of the straight line
  (Bresenham's) from the last point to the new one, both ends included.
- **The fill** starts at the pressed pixel. It spreads up, down, left and right, not across corners,
  to pixels whose red, green and blue each differ by at most 2 from the *pressed pixel's*, and that
  don't have the new color yet. If the pressed pixel has the new color already, nothing happens. The
  canvas's edge doesn't stop it earlier or treat it differently, so a fill that escapes a shape colors
  everything around it.
- **For the server** a fill is one command, as one move is (§5), and one step for the game's Undo.
- **Checked:** the game's own script was run offline in a hidden browser, without a server, and given
  the same strokes and fills as our copy. 40 rounds (400 strokes, 2,165 moves, 160 fills, in all sizes
  and colors) and the 25 scenes of spec 11 left the same picture, every one of 480,000 pixels.
- **Seen live 2026-12-27** (T11.8): fills and strokes in color by dispatched events, in private rooms. Our
  copy, given the same steps, had the same picture as the drawer's canvas and as the guesser's, without one
  differing pixel, for every scene that was compared, at Fast and at Natural, in Normal and Combination mode.

## 6. Selecting tool, color and size
Before the first stroke:
1. Brush: dispatch `click` on `tools[0]`.
2. Black: find the `colors` element whose computed `backgroundColor` is `rgb(0, 0, 0)` and dispatch
   `pointerdown` with `button: 0`. Swatches listen only for `pointerdown`; a `click` does nothing
   *(confirmed from code)*.
3. Size: dispatch `click` on `sizes[i]` for the chosen preset. Each preset has its own `click`
   handler *(confirmed from code, 2026-12-22)*, so a click on a preset that isn't shown (the toolbar
   shows one size button, §1) selects it as well *(seen live 2026-12-22, T4.4)*.
Don't use the game's hotkeys; users can rebind them.

Seen live on 2026-12-22 (the live smoke test, T4.4). The toolbar was first set to fill, red
`rgb(239, 19, 11)` and the 4 preset. The extension's three events then selected brush, black and
the 32 preset, and the turn was drawn in black only, with lines about 35 canvas px wide and no fill.
- **All five presets are hidden:** none of the `sizes` elements has a size on screen. The size
  button you see is a separate element, `.size-preview`.
- **What the game marks:**
  - the selected tool and preset get the class `selected`, and anything clicked once keeps `clicked`;
  - the current color shows as the background of `.color-preview-mobile`;
  - `#color-preview-primary`'s computed background stays transparent.
  These are notes only; the extension reads none of them.
- **Trusted clicks may fail at first:** a Playwright click on the fill tool timed out at the start of
  the turn, waiting for the toolbar to stop moving (it slides in). The extension's dispatched events
  don't wait for that.

Implementation (`apps/extension/src/drawing/toolbar.ts`, T4.4): `selectToolbar(size)` finds all three
controls first. If any is missing, it throws `ToolbarMissingError` naming them and dispatches
nothing, so the toolbar is never half-changed. The swatch `pointerdown` uses our synthetic pointer
id 9001 (§4), so the shim covers it if the swatch ever captures the pointer.

## 6a. Clearing the canvas *(v1.2, T9.1; seen live 2026-12-23)*
"Draw another" (spec 01) presses the game's own Clear control: a `click` on `actions[1]`.
- **It clears at once, for everyone.** No confirmation. In a private room with two players, a
  dispatched (untrusted) `click` left the drawer's canvas pure white when `dispatchEvent`
  returned, and the other player's within the second. It works only while you are the drawer.
- **A stroke under way goes on after it.** Clear, pressed while the mouse was down, wiped what was
  there, and the moves after it drew again, the same on both pages. So our own pointer is released
  first (spec 01).
- **Not one of the self-check's selectors (§8).** Without it the bot still draws; only "Draw
  another" isn't offered.
- Never the `C` hotkey, for §6's reason.

## 6b. The palette *(M11, 2026-12-24)*
The 26 colors in the game's order, with the names that its tooltips show. In our code:
`packages/shared/src/scene/palette.ts`.

| Name | Red, green, blue | Name | Red, green, blue |
|---|---|---|---|
| White | 255, 255, 255 | Black | 0, 0, 0 |
| Light Gray | 193, 193, 193 | Gray | 80, 80, 80 |
| Red | 239, 19, 11 | Dark Red | 116, 11, 7 |
| Orange | 255, 113, 0 | Dark Orange | 194, 56, 0 |
| Yellow | 255, 228, 0 | Dark Yellow | 232, 162, 0 |
| Green | 0, 204, 0 | Dark Green | 0, 70, 25 |
| Mint | 0, 255, 145 | Dark Mint | 0, 120, 93 |
| Skyblue | 0, 178, 255 | Dark Skyblue | 0, 86, 158 |
| Seablue | 35, 31, 211 | Dark Seablue | 14, 8, 101 |
| Purple | 163, 0, 186 | Dark Purple | 85, 0, 105 |
| Pink | 223, 105, 167 | Dark Pink | 135, 53, 84 |
| Beige | 255, 172, 142 | Dark Beige | 204, 119, 77 |
| Brown | 160, 82, 45 | Dark Brown | 99, 48, 13 |

- **A swatch is found by its computed background color,** as black is in §6, not by its place: the
  toolbar shows the light colors in one row and the dark ones below.
- **Choosing a color, a tool or a size takes effect at once.** Only moves are throttled (§4).
- **The fill tool** is `tools[1]`, chosen with a `click` as the brush is in §6. A fill is a `pointerdown` and a
  `pointerup` on the canvas *(seen live 2026-12-27)*.

**The bar** (`gameBar`), at 1920×1080, 1536×730, 1366×650, 1200×800 and 1024×768:
- It is `position: relative`, 48 px high, across the page's whole width: clock at the left, the
  word centered over the canvas, the settings gear (48 px) at the right end.
- It is always at the top of the page. The toolbar is not: from 1366×650 to 1536×730, usual laptop
  sizes, it is below the fold until you scroll. It also has no room to spare: its groups fill the
  canvas's width.
- An absolutely positioned child near the right end moved none of the game's elements, and the
  longest Combination word tried ("washing machine+star") stayed clear of it.

## 7. Detecting the user drawing
Listen (capture phase) for `pointerdown` on the canvas with `isTrusted === true`. If seen while
DRAWING and `stopWhenUserDraws` is true → abort. Our abort always sends `pointerup` for our pointer
first so the game releases it.

*(T5.4, 2026-12-22.)* `src/content/controller.ts`, `onPointerDown`:
- The listener is on `document`, capture phase, added on switch ON and removed on OFF and
  `stop()`. So it runs before the game's own listener on the canvas.
- It counts a press only if `event.isTrusted`, the setting is on, `event.target` is the canvas
  itself (not the toolbar or the chat) and the turn is still working. "Working" covers every
  active state of spec 01 ("userDrew (from any active state)"): fetching, the start delay and
  drawing. Not after `done`, `no-match`, `no-time` or `late-start`, and not outside our turn.
- It aborts with reason `user-drew` and reports `aborted: user-drew` (spec 01).
- The driver sends our `pointerup` inside the `abort()` call (spec 03 §5). So by the time the
  game sees the user's `pointerdown`, our pointer is released and the game takes the user's. The
  user's press is not stopped or changed.

## 8. Self-check
The page counts as changed, and the status becomes
`{kind:"error", message:"skribbl.io changed — AutoSketch needs an update"}`, when either holds:
1. **`gameRoot` (`#game`) is not in the page 5 s or more after load.** It is always in the DOM, hidden
   on the home screen *(confirmed from code)*, so its absence means the markup changed.
2. **In a room (`gameRoot` displayed), a selector the bot depends on matches nothing for 5 s:**
   `canvas`, `wrapper`, `wordContainer`, `wordText`, `clock`, `tools`, `colors`, `sizes`,
   `wordChoices`. A selector counts as present if it matches at least one element. *(`wordChoices`
   since v1.1, T8.4: it is always in the page, spec 07 §3.)*

Behavior (`apps/extension/src/skribbl/self-check.ts`, T3.5; approved 2026-12-19, extended 2026-12-20):
- It runs whenever the switch is ON, also when switched on later, started and stopped with the turn
  detector. It checks once at start, then every 1 s. Nothing runs while OFF.
- "Load" is when the content script creates the self-check, once, at `document_idle`. With the switch
  ON at load, a missing `#game` is reported at the 5 s check; switched on later, at the first check.
- For case 2, the 5 s run from the first check that found something missing, and it must be missing
  at every check since. They are measured by the clock rather than by counting checks (background tabs
  run timers less often), so a report comes 5–6 s after an element disappears, or at the 5 s check if
  it was already missing at start.
- It reports once per spell. When nothing is missing any more, or `gameRoot` is hidden (left the
  room), it reports recovery once, and the status goes back to `idle`. Stopping forgets everything
  without reporting recovery.
- *(v1.3, planned)* Before the error shows, the other selector set is tried. While it shows, a newer
  set is asked for, and a copy whose user agreed to it sends a report (spec 10 §3, §5).

## 9. Lobby (live smoke test only)
Observed on the live site on 2026-12-21 (T3.1). The extension never uses these: it acts only during
your turn. The live smoke test (`apps/extension/e2e/live-smoke.ts`) and the live checks of v1.1 and
v1.2 (`live-v11.ts`, T8.11; `live-v12.ts`, T9.7) use them to set up a private room. They live in
`LOBBY_SELECTORS` in `selectors.ts`.

| Name | Selector | Meaning |
|---|---|---|
| `nameInput` | `input.input-name` | Player name on the home screen |
| `play` | `button.button-play` | "Play!": joins a public game, or the room in the URL (`https://skribbl.io/?<code>`) |
| `createRoom` | `button.button-create` | "Create Private Room" |
| `inviteLink` | `#input-invite` | In the lobby, its `value` is the room's invite URL |
| `startGame` | `#button-start-game` | "Start!", for the room's creator |
| `wordChoice` | `#game-canvas .words .word` | The words offered to the drawer in the canvas overlay; click one |
| `customWords` | `#item-settings-customwords` | Lobby textarea (creator only): "Minimum of 10 words. 1-32 characters per word! 20000 characters maximum. Separated by a , (comma)" |
| `customWordsOnly` | `#item-settings-customwordsonly` | Lobby checkbox "Use custom words only" |
| `rounds` | `#item-settings-rounds` | *(T8.11, 2026-12-23)* Lobby select "Rounds": values `2` to `10`, default `3` |
| `drawTime` | `#item-settings-drawtime` | *(T8.11)* Lobby select "Drawtime", in seconds: `15`, `20`, `30` to `100` in tens, `120` to `240` in thirties; default `80` |
| `wordMode` | `#item-settings-mode` | *(T8.11)* Lobby select "Word Mode": `0` Normal (default), `1` Hidden, `2` Combination (`WORD_MODES` in `selectors.ts`) |
| `wordCount` | `#item-settings-wordcount` | *(T8.11)* Lobby select "Word Count": `1` to `5`, default `3` |
| `chatInput` | `#game-chat .chat-form input` | The chat box ("Type your guess here..."); a guess is typed here and sent with Enter |
| `chat` | `#game-chat` | *(T8.11)* The chat column: the messages and the box. A right guess shows as "<name> guessed the word!" |
| `adFrames` | `iframe` | *(T7.3, 2026-12-22)* The page's frames, where its third-party ads load (seen in the chat column and above the game). The store screenshots hide them (visibility only, so nothing moves) |

Observed on 2026-12-21 (not relied on by the extension):
- **Start** was enabled as soon as the room existed. The game then showed "Round 1" for about 3 s.
- **First drawer:** in 2 games out of 2, the player who joined was offered the words first, not the
  room's creator. The smoke test therefore lets whichever player is offered words draw.
- **Choosing:** 3 words are offered, with a 15 s clock. After a word is picked, the clock showed 80
  (the default draw time) and "Round 1 of 3".
- **Canvas at the first turn:** pure white (0 of 1,976 grid samples not white), and the default
  color was black.

Observed on 2026-12-22 (the extension's live run):
- **Custom words:** the creator filled `customWords` with 10 Quick, Draw! categories (comma-separated)
  and ticked `customWordsOnly`. Every word offered came from that list. The game reads the textarea
  on `change`, so the test tabs out of it.
  *(T5.2–T5.5 run, 2026-12-22.)* With only 3 words ("cat, sun, tree") the game started anyway and
  **silently ignored the list**: it offered its own words (push / detergent / invincible). The same
  3 words repeated to 10 entries were accepted, and the game offered repeats ("tree / cat / tree"):
  it counts entries, not distinct words.
- **First drawer:** again the player who joined, so 3 games out of 3. The test still handles the
  creator drawing first: it picks a word, and the other player types it in `chatInput` to end that
  turn.
- **Canvas:** 800×600 shown at 672×504 again, and pure white at the first turn.

Observed on 2026-12-23 (T8.11: three runs of v1.1's live check, two games each):
- **Settings:** the creator set `rounds`, `drawTime`, `wordMode` and `wordCount` before the other
  player joined, and the game used them (5 words offered; Combination's two rounds of choice).
- **Guesses:** with one guesser, a right guess ends the turn at once. The chat then reads
  "<name> guessed the word!" and "The word was '<word>'".
- **Combination guesses:** the guesser types the drawer's word as shown, `+` included ("lock+cat").
  It was taken at the first try in all 9 Combination turns.
- **Combination with 10 custom words:** the 10 candidates (5 first, 5 second) were the 10 entries,
  each once, in every choice seen. In Normal mode, 5 of the 10 were offered, none twice.
