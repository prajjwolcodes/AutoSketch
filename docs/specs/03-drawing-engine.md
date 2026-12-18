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

## 4. Brush size — `autoBrush(canvasW)`
`canvasW < 600 → 4`, otherwise `10`. User setting overrides.

## 5. Driver — `drawPlan(plan, canvas, signal)`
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

## 6. Picking which drawing to use
The API returns one drawing chosen at random from the top N for the category (spec 04), so
repeat turns with the same word look different. The extension doesn't rank drawings.
