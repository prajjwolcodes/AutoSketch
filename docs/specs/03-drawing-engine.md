# Spec 03 — Drawing engine

Pure functions in `packages/shared/src/strokes/`; the DOM-facing driver lives in
`apps/extension/src/drawing/`.

## 1. Input format
Quick, Draw! "simplified" format, as returned by the API (spec 04):
```ts
type Stroke = [xs: number[], ys: number[]];   // same length, integers 0..255
type QDDrawing = { id: string; strokes: Stroke[]; width: 256; height: 256 };
```

## 2. Fitting to the canvas — `fitStrokes(drawing, canvasW, canvasH, marginRatio = 0.12)`
1. Compute the bounding box of all points (minX, minY, maxX, maxY); treat a zero width/height as 1.
2. `scale = min((canvasW*(1-2m)) / bw, (canvasH*(1-2m)) / bh)`.
3. Offset so the scaled box is centered on the canvas.
4. Round to integers; drop consecutive duplicate points.
5. Return `Point[][]` in canvas pixels.
Unit tests: square, wide, tall, single-point stroke, empty drawing (returns []).

Implementation details *(T4.1, 2026-12-20; approved 2026-12-21)*:
- The box's **midpoint** goes to the canvas center: `offset = canvas/2 − mid(box) × scale`. (Using
  `min + size/2` would put a dot or a straight line off center, because of the zero-counts-as-1
  rule.) A dot lands at the canvas center.
- After rounding, points are **clamped** to `0..canvasW−1` / `0..canvasH−1`, which matters only
  with `marginRatio = 0`.
- Strokes left with no points are dropped. If `xs` and `ys` differ in length, the extra values are
  ignored. The input isn't changed.
- *(v1.3, T10.2)* The lines of the user's own image use a margin of 6% (spec 09 §4).

## 2a. Two drawings side by side — `fitSideBySide(left, right, canvasW, canvasH, marginRatio = 0.12)`
*(v1.1, approved 2026-12-22; for Combination turns, spec 07 §6. T8.2.)*
1. `half = floor(canvasW / 2)`.
2. **Left:** `fitStrokes(left, half, canvasH, marginRatio)`.
3. **Right:** `fitStrokes(right, canvasW − half, canvasH, marginRatio)`, then `half` added to every
   x.
4. Return the left drawing's strokes, then the right's, as one `Point[][]` in canvas pixels.

- **Each drawing is scaled on its own,** so a wide drawing doesn't shrink the other one.
- **Each stays in its half:** `fitStrokes` clamps, so left x ≤ `half − 1` and right x ≥ `half`.
- **The margin is the usual one, per half:** 12% of the half's width on each side, so the gap
  between the drawings is 24% of a half. On the 800 × 600 canvas (spec 02 §3), each drawing fits
  in 304 × 456 px, with 96 px between them.
- **One plan:** `planSchedule` (§3) gets all the strokes, in that order. One time budget covers
  both. If time is short it drops the shortest strokes of either drawing; with very little time
  that can leave one drawing out, as it can leave a single drawing incomplete.

Unit tests:
- two squares, each centered in its half;
- every left x < `half` ≤ every right x;
- an odd width (801: halves of 400 and 401);
- a wide and a tall drawing, each scaled on its own;
- an empty drawing gives only the other's strokes, still in its own half;
- the inputs aren't changed.

## 3. Segment budget — `planSchedule(strokes, opts)`
Inputs: fitted strokes, `secondsLeft` (from `clock`), speed preset, `budgetRatio = 0.6`.
- Gap between moves: `fast` = 13 ms, `natural` = 25 ms (± 5 ms jitter, never < 13).
- Pause between strokes: `fast` = 30 ms, `natural` = 120–300 ms.
- `estimatedMs = Σ(points) * gap + Σ(strokes) * pause + start overhead`.
- If `estimatedMs > secondsLeft * 1000 * budgetRatio`: simplify with Ramer–Douglas–Peucker,
  increasing epsilon (1, 2, 4, 8 px) until it fits; if it still doesn't fit, drop the shortest
  strokes until it does.
- Return `{ strokes, gapMs, pauseMs, estimatedMs }`.
Unit tests: fits without change; needs RDP; needs stroke dropping; deterministic with a seeded RNG.

Implementation details *(T4.2, 2026-12-20; approved 2026-12-21)*:
- **Timings are drawn once, per move and per stroke.** `gapMs[i]` holds one wait per pointermove
  of stroke `i` (`strokes[i].length − 1` entries); `pauseMs[i]` is the wait after its pointerup.
  The driver (§5) plays these exactly, so the estimate is what the drawing will take, barring
  late timers.
- **The estimate counts moves, not points:** `overheadMs + Σ gapMs + Σ pauseMs`. The pointerdown
  has no wait before it, so a one-point stroke costs only its pause. An empty plan is 0 ms.
- **Start overhead** = `overheadMs`, default **500 ms**: toolbar selection and slack. A caller that
  plans before the start delay (spec 01, 0.5–1.5 s) adds that delay to it.
- **Jitter:** `natural` gaps are whole ms, uniform over 20–30; pauses are whole ms, uniform over
  120–300. `fast` is fixed at 13 / 30 and uses no random numbers.
- **Fits** means `estimatedMs ≤ budget` (equal fits). `secondsLeft` that isn't finite or is below 0
  counts as 0, giving an empty plan.
- **RDP** measures each point's distance to the **segment** between the kept points, not the
  infinite line, so a stroke that doubles back keeps its far end. Every dropped point is within
  epsilon of the result. `epsilon` in the result is the one applied (0 = as given).
- **"Shortest"** = path length in px. On ties the later stroke goes first. Strokes are dropped
  from the 8 px plan together with the timings already drawn for them, so no new random numbers
  are drawn. If nothing fits, the result is an empty plan with every stroke dropped, and the
  content script shows status `no-time` (spec 01).
- Result: `{ strokes, gapMs, pauseMs, estimatedMs, epsilon, droppedStrokes }`. The two extra fields
  are for the status and logs.
- **Seeded RNG:** `opts.random` (default `Math.random`). Tests use `seededRandom(seed)`
  (mulberry32) from the same folder.
- *(M11, 2026-12-24)* **For a scene** (spec 11 §7) two more options, one
  entry per stroke: `priorities` and `changes`. With `priorities`, strokes numbered 2 or more are left
  out first, the highest number first and all of a number together, before anything is simplified; the
  result's `kept` says which strokes are left. `changes` adds the time for choosing a color, tool or
  size (`CHANGE_MS`: 30 ms, or 200–400 ms at `natural`). Without them nothing is different.
  `planScene(steps, …)` (`packages/shared/src/scene/plan.ts`) sets both from a scene's steps, and gives the
  plan with the steps that are left.

## 4. Brush size — `autoBrush(canvasW)`
`canvasW < 600 → 4`, otherwise `10`. User setting overrides.
In `packages/shared/src/strokes/brush.ts`: `autoBrush(canvasW)`, and `resolveBrush(setting, canvasW)`
for the setting `"auto" | BrushSize`. `canvasW` is the canvas's `width` attribute, which was 800
live (spec 02 §3), so `"auto"` gives 10 there *(confirmed 2026-12-22)*. Live with `"auto"`, the
10 px preset (index 1) was selected and the lines measured 10–11 px on both players' canvases.

## 5. Driver — `drawPlan(plan, canvas, signal)`
*(M11, 2026-12-27)* A plan with `steps` is a rich drawing's: see "With colors and fills" below. For a plan
without them, which is Simple's, the driver sends the same events as before.

```
selectTool(); selectColor(black); selectSize(size)
for each stroke:
  if signal.aborted → cleanup and return
  rect = canvas.getBoundingClientRect()
  pointerdown at p0
  for each next point: wait(gap) ; if aborted → pointerup at last point, return ; pointermove
  pointerup at last point
  wait(pause)
report progress after each stroke (points drawn / total points)
```
- A one-point stroke is pointerdown + pointerup (the game draws a dot).
- Timing uses `setTimeout` chained on `performance.now()` targets so lateness doesn't add up;
  if a wait runs late, never send two moves less than 13 ms apart.
- Background tabs throttle timers to about 1/s. If `document.hidden` becomes true while drawing,
  keep going (moves just slow down) and log it in the status.
- Before each stroke, re-check "my turn" (spec 02 §2); stop if it's false.

Implementation details *(T4.5, 2026-12-22; to confirm)*. `apps/extension/src/drawing/driver.ts`:
`drawPlan(plan, { canvas, signal, size, stillMyTurn?, onProgress?, now? })`.
- **Result:** `{ outcome, reason?, missing?, pointsDrawn, totalPoints, wasHidden }`. `outcome` is one of:
  - `"done"`;
  - `"aborted"`, with `reason` = `signal.reason`, the content script's `AbortReason`;
  - `"not-my-turn"`, when `stillMyTurn()` was false before a stroke;
  - `"toolbar-missing"`, with `missing`; nothing was drawn.
- **Toolbar** selection (spec 02 §6) comes first and is all-or-nothing. A signal already aborted
  dispatches nothing at all, not even toolbar events.
- **One timeline:** a running target starts at the first `pointerdown`. Each move adds its gap and
  each pause adds itself. A move waits for `max(target, previous move + 13 ms)`, re-arming the timer
  if it fires early. After a stall, moves go out 13 ms apart, and pauses shrink, until the drawing is
  back on schedule. So lateness doesn't add up. **No wait after the last stroke.**
- **Abort:** every wait also ends on the signal's `abort` event, so the driver stops at once. A
  stroke in progress gets its `pointerup` at the last point sent; between strokes no pointer is down.
  *(T5.4)* The `pointerup` goes out from an `abort` listener, so it is sent inside the
  `abort()` call itself, before the code that aborted carries on. Stop when I draw relies on this
  (spec 02 §7). It is sent once, also when the abort comes while our own `pointerdown` is being
  dispatched.
- **Hidden tab:** the driver keeps drawing and returns `wasHidden: true`. The `Status` type (spec 01)
  has no field for "log it in the status"; showing it moved to the v2 backlog (2026-12-22).
- **Progress:** `onProgress(pointsDrawn / totalPoints)` after each stroke's `pointerup`, ending at 1.

**With colors and fills** *(M11, T11.6)*: each stroke of the plan has a step, which says tool, color and size.
- **Before a brush stroke** its color and size are chosen, each only if it isn't chosen already.
- **A fill** reads the canvas (`readCanvas`) and does the check of spec 11 §5 (`mayFill`). If it passes: color,
  fill tool, press, release, brush, all in one go, without a wait between. Otherwise nothing is pressed.
  Pixels that can't be read count as not safe. `skippedFills` in the result says how many were left out.
- **So the fill tool is never the chosen one while the driver waits.** Whoever presses on the canvas gets the
  brush.
- **However it ends** (done, abort, not my turn, a control gone), brush, black and the drawing's own size are
  chosen again. On an abort that happens inside `abort()`, right after our `pointerup`: your own press, which
  causes it, then draws a black line.
- **`"toolbar-missing"`** can now also come in the middle, if a color, size or tool has gone from the page by
  then. The status is the self-check's, as before.

## 6. Picking which drawing to use
*(Decided 2026-12-22.)* The background worker gets **every** drawing of the category once, with
`GET /api/v1/drawing?word=…&all=1` (spec 04 §4), and keeps them for the browser session.
- **Picking:** each turn it picks one at random from those **not used yet**, so all of them (up to
  30) come up before any repeats.
- **Rounds:** when all have been used, a new round starts with all again. The new round never
  starts with the drawing just drawn: if the random pick lands on it, the next one in the list is
  taken instead, and the skipped drawing stays in the round for later.
- **Per category, not per word:** every word that resolves to the category shares one round, so
  "cat" and "kittens" don't repeat each other's drawings.
- **Combination turns** (spec 07 §6): each part asks for its own drawing, so each picks from its own
  category's round. Two parts of one Quick, Draw! category get two different drawings.
- **No ranking:** the extension doesn't rank Quick, Draw! drawings; the API's up to 30 are the pipeline's
  choice (spec 04 §2).
- **Icon words have an order** *(v1.2, T9.3)*: a turn starts with the first drawing, the one the
  review chose (spec 08 §8). Each "Draw another" takes the next one, and after the last the first
  again. A new turn with the same word starts with the first again.
- **"Draw another"** (spec 01) asks for one more pick. For a Quick, Draw! word that is the round
  above, so it never gives the drawing just shown.
- **For Rich, the best pictures come first** *(M11, T11.7)*: those with a recipe by hand, then those with one by
  rule, then the others, as outlines. For a Quick, Draw! word the pick is at random within the first of
  these groups that has an unused one. Icons keep their order within each group.
  - The round is over when the word's pictures of all groups have been used.
  - A recipe by hand that isn't of one of the word's own drawings is one more picture, before all others:
    "beach" is a scene of several things.
  - For Simple all drawings are alike, as before.
- **Code:** `apps/extension/src/background/drawings.ts`. Its cache rules (limits, the session
  mirror) are in spec 01 "Background worker".

## 7. The order of an icon word's drawings — `orderByDifference(items, strokesOf)`
*(v1.2, T9.3; `packages/shared/src/strokes/difference.ts`.)* An icon word can have several icons:
one per set, and its plural's (spec 08 §2). Sets often draw nearly the same picture of a bell or a
clipboard, and clearing the canvas for the same picture helps nobody. So the API orders them by how
different they look:
1. The first item stays first.
2. Each next item is the one least like all those before it: the largest *smallest distance* to
   them. Ties go to the earlier item.
3. It stops when that distance is below **11** (`ALIKE_DISTANCE`): what is left looks like a
   picture already on the list, and is left out.

**Distance** — `drawingDistance(a, b)`, in units of the 255 box:
- Points every 6 units along each drawing's strokes, each drawing centered on its bounding box's
  middle (as `fitStrokes` centers it).
- For each point of one, the distance to the nearest point of the other; the mean of these. The
  larger of the two directions counts, so a drawing with an extra part isn't "like" one without.

**Why 11:** 553 pairs of icons for the same list word, sorted by distance and looked at on a
contact sheet (2026-12-23). Below about 11 they are the same picture (bell 10.1, clipboard 10.4,
trash can 9.8, spade 7.0, also when one is a fill-based outline). From 11 on they start to differ
(coffin 11.0, paw 11.5, high heels 12.0, globe 12.4), with some near-copies up to 13, which the
order puts last.
