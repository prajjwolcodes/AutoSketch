# Spec 09 — Image fallback for words with no drawing

*Status: proposed 2026-12-24 (M10, v1.3), waiting for review. Nothing here is built yet. The numbers
come from a prototype that isn't in the repository, and from probes in Chrome 159.*

When it's your turn and AutoSketch has no drawing for your word, you can give it an image: drop an
image file on the page, or copy an image and press Ctrl+V. AutoSketch turns it into lines, in your
browser, and draws them like any other drawing: the same pacing, time budget and stop rules. The
image never leaves your computer.

## Decisions (for review)
1. **The tracer is our own code, without a library** (§5): about 8 KB minified. The whole extension
   grows from 65 KB to about 85 KB; the limit is 300 KB.
2. **Edges are looked for in red, green and blue, not in greyscale** as the request had it (§4). In
   grey, two colors of equal brightness have no border: a pizza's cheese and crust ran together.
3. **Fetching an image from its link is not in v1.3** (§3). It would need an optional permission for
   every website. By Chromium's source the browser usually hands the image over with the drag (still
   to be tried by hand), and "Copy image" with Ctrl+V covers the rest.
4. **A drop anywhere on the page counts,** not only on the canvas. Otherwise a file dropped just
   beside it opens in a new tab, over the game.
5. **If the canvas isn't blank, it is cleared first,** as "Draw another" does, also when you drew on
   it yourself. A second image replaces the first the same way.
6. **No start delay:** you have just asked for the drawing.
7. **Only for a word with no drawing,** as asked. Other cases are in §11.

## 1. What you see
**The offer** is a small note in the bar above the canvas (§2). The popup says it too:
"No drawing for 'X'. Drop or paste an image on the skribbl.io page to draw it, or draw it yourself."
- It opens when the status becomes `no-match` (spec 01). A Combination word counts as one word: one
  image, across the whole canvas.
- It closes when the turn ends, the switch goes OFF, the content script stops, or an error shows
  ("skribbl.io changed", or an unexpected one).
- It stays after an image was drawn, and after you stopped the drawing by pressing on the canvas, so
  you can give it another one.
- "Draw another" never shows with it: that needs a drawing from our server.
- Not for `error`, `no-time` or `late-start`.

**What the note says** (line 1 / line 2):

| When | Text |
|---|---|
| the word has no drawing | No drawing for this word / Drop or paste an image to draw it |
| an image is held over the page | Drop the image here |
| it is being read and traced | Tracing your image… |
| it is being drawn, is drawn, or you stopped it | Drop or paste another image / to replace this one |
| not an image, or a broken one | Can't read that as an image / Try a PNG, JPEG, WebP, GIF, BMP or SVG |
| over 20 MB or 50 megapixels | That image is too big / The limit is 20 MB, 50 megapixels |
| no lines in it (one flat color, say) | Found no lines in that image / Try a simpler one |
| only a link came with the drop (§3) | Only a link came with it / Copy the image instead, then press Ctrl+V |
| too little time left (§6) | Not enough time / to draw this image |
| the canvas isn't blank and has no Clear control (§6) | Clear the canvas first / then drop or paste the image again |

A text about a failure stays until your next try or the end of the turn. On a Mac it says ⌘V.

## 2. The note
- **Where:** in the game's bar (`gameBar`), 56 px from its right end, where "Draw another" goes
  otherwise (spec 05 §5). Absolutely positioned, so nothing of the game's moves.
- **It fits.** Measured on the live site (2026-12-24) with a note of 204 × 40 px and a long
  Combination word ("merry-go-round+fire extinguisher"): 112 px stay free between them at 1024×768,
  180 px at 1200×800, 244 px at 1366×650, 1536×730 and 1920×1080. No text of §1 may be wider
  than 260 px.
- **What:** `<div id="autosketch-image-note">` with an open shadow root and its own `<style>`; white on
  `#1f2937`. `pointer-events: none`, so it never takes a click; `role="status"`, so screen readers
  say each new text.
- **The canvas gets a green outline** while an image is held over the page: one data attribute on the
  canvas and one `<style>`, both gone when the drag ends, as for the word marks (spec 07 §4). It is
  drawn inside the canvas's edge, so nothing moves.
- **Only you see it,** as with the button. Without `gameBar` there is no note; dropping and pasting
  still work.

## 3. Getting the image
The listeners (`dragenter`, `dragover`, `dragleave`, `drop`, `paste`; on `document`, capture phase)
are there only while the offer is open. Only real events count (`event.isTrusted`), so the page's own
scripts can't feed AutoSketch an image.

**Dropped**
- A drag that carries a file or a link is accepted anywhere on the page. That also keeps the
  browser from opening it in a new tab, as it did in the probe. A drag of plain text is left alone.
- During the drag the browser already tells the type of each file, such as `image/png`, but it gives
  us the file only with the drop. So the outline shows for images and for links (an image may come
  with one), not for other files.
- The first image among the files is used.

**Pasted**
- The first image on the clipboard is used: a copied image, a screenshot, a copied image file.
- No permission is needed. The browser gives us the content because you pressed Ctrl+V.
- **A paste that also holds plain text is left alone:** the text goes into the chat box, as always.
- Seen: skribbl.io listens for neither drops nor pastes, and pasting an image into its chat box
  puts nothing there.

**Read** with an `<img>` element that is never added to the page, from a blob URL that is dropped
afterwards. It reads PNG, JPEG, WebP, GIF (the first frame), BMP and SVG. An SVG's scripts don't run
and its outside images aren't fetched (tested). Only the small copy of §4 is kept, until its lines
are found.

**An image dragged straight from a web page**
- **Usually it comes as a file.** By Chromium's source, the browser puts the image itself into the
  drag and gives it to the page as a file. The exception is an image dragged within the page it is
  on, when it comes from another site. A script can't confirm this, because Chrome's test interface
  leaves files out of the drags it makes. So it is tried by hand (T10.10), and nothing depends on it.
- **Otherwise only a link comes,** and the note says to copy the image instead.
- **What fetching the link would take.** AutoSketch may talk only to skribbl.io and our API. For an
  image on any other site it would need:
  1. `"optional_host_permissions": ["https://*/*"]` in the manifest. It grants nothing at install,
     and `<all_urls>` never goes into the required permissions;
  2. at the moment of use, a button in the note, then the browser's own question whether AutoSketch
     may read that site (it must follow a click, and a content script can't ask it itself);
  3. then the background fetches the image.
- **Recommendation: leave it out of v1.3.**
  - It is rarely needed, if the file usually comes.
  - A permission question in the middle of an 80 s turn takes longer than "Copy image" and Ctrl+V.
  - "The extension only talks to our API" (CLAUDE.md, the privacy page) would no longer be true, and
    Chrome says that reviews may take longer for extensions that ask for broad host permissions.
  - It can be added later without changing the rest, if the drag by hand shows that it is needed.

## 4. From image to lines (`packages/shared/src/image/`)
Pure functions: pixels in, lines out, no DOM, the same result every time.

1. **Small copy.** The longer side gets the level's size (below), but never more than the image's own
   size or 128 px, whichever is larger: a 48 px icon blown up to 240 px fell into pieces. An SVG
   always gets the level's size. Big images are halved step by step, so thin lines aren't skipped.
2. **Paper.** Transparent parts become white, or black if what is drawn is nearly white (mean
   brightness over 200 of 255).
3. **Background.** If at least 75% of the border has nearly one color (within 24 of its median), that
   color, followed in from the border, becomes perfectly flat, so paper grain and JPEG noise draw
   nothing. A photo with a busy background keeps it (§11).
4. **Dark background** (mean brightness under 100), or black paper from step 2: the image is traced as
   its negative, since the light side is the drawing.
5. **Edges.** A difference of Gaussians (σ 1.4 and 2.24) on red, green and blue; at each pixel the
   color with the strongest answer counts, and only where the pixel is *darker* than what is around
   it. So an edge gives one line, on its dark side, and a black outline gives one line along its
   middle.
6. **Kept or not.** A line starts where the answer reaches the level's upper threshold, and goes on
   while it stays above the lower one.
7. **Dots.** Small solid spots that no kept line runs through (eyes, buttons) become a dot or a small
   ellipse.
8. **Thinned** to one pixel (Zhang–Suen), then **followed** into lines: straight on at crossings, and
   loops close.
9. **Joined.** Line ends closer than the level's gap are joined, nearest first; an end just short of
   another line runs on to it. The ends are looked up in a grid: comparing every pair took a
   second on an engraving.
10. **Tidied.** Each point becomes the mean of 5; lines under the level's shortest length go; the
    longest ones stay, up to the level's maximum.
11. **From here as for every drawing:** `rdpSimplify` (0.7 px of the small copy), `fitStrokes`,
    `planSchedule` (spec 03). Only the margin differs: 6% of the canvas instead of 12%, because an
    image has more detail and needs the room.

| Level | Longer side | Start / go on at | Shortest line | Most lines | Most dots | Gap |
|---|---|---|---|---|---|---|
| low | 128 px | 7 / 3 | 10% | 20 | 4 | 2.5% |
| **medium** (default) | 240 px | 5 / 2 | 5% | 50 | 8 | 2% |
| high | 320 px | 4 / 1.6 | 3% | 100 | 16 | 1.5% |

Thresholds are in brightness steps of 255; percentages are of the small copy's longer side. These are
the prototype's values. If T10.2 changes one, it repeats the comparison of §5.

## 5. Why this method
Three methods were tried on 40 images (2026-12-24): 8 simple shapes, 11 pieces of clip art, 13
cartoons and logos, 4 engravings, 4 photos. Canvas 800×600, brush 10 px, 60 s left. Each cell has the
median number of strokes and the seconds at Fast, with the longest in brackets:

| Images | Ours, low | Ours, medium | Ours, high | Canny edges | Color areas |
|---|---|---|---|---|---|
| simple shapes | 2, 0.9 s (1.1) | 4, 1.2 s (1.2) | 5, 1.2 s (1.6) | 5, 1.3 s (2.0) | 4, 1.1 s (1.6) |
| clip art | 7, 1.8 s (2.5) | 9, 2.3 s (3.6) | 15, 3.0 s (4.7) | 13, 2.9 s (5.3) | 11, 2.6 s (8.0) |
| cartoons, logos | 9, 1.7 s (2.3) | 10, 2.1 s (3.8) | 14, 2.6 s (5.1) | 15, 3.7 s (5.6) | 14, 3.7 s (6.2) |
| engravings | 15, 2.4 s (3.1) | 43, 6.3 s (7.7) | 79, 10.6 s (15.4) | 53, 10.1 s (17.5) | 75, 17.0 s (31.5) |
| photos | 16, 2.0 s (3.6) | 51, 5.6 s (8.5) | 101, 11.1 s (14.9) | 73, 11.0 s (17.5) | 86, 19.0 s (22.3) |

At Natural speed, medium takes about 5 s for clip art and cartoons, and 18 s for engravings and photos
(24.6 s at most). With 60 s left, a drawing may take 36 s.

- **Canny** (the usual edge detector) and **color areas** (reduce to 6 colors, draw their borders) see
  both sides of a black outline, so every cartoon comes out double, and engravings turn into dark
  patches. That is why ours was chosen.
- **What ours does worse:** a pale part on white can stay open or go missing, such as a bicycle's
  light grey handlebar. Canny closes those better.
- **Photos** are best effort, as asked. The main shapes come out; a busy background comes with them,
  and "low" is often the clearest.

**Libraries** (npm, 2026-12-24):

| Library | Licence | Size, unpacked | Why not |
|---|---|---|---|
| potrace, esm-potrace-wasm | GPL-2.0 | 97 KB, 99 KB | the licence would bind the whole extension |
| marchingsquares | AGPL-3.0 | | the same |
| imagetracerjs, d3-contour, vectortracer | Unlicense, ISC, MIT | 3.2 MB, 39 KB, 163 KB | they trace areas: double outlines |
| skeleton-tracing-js | MIT | 52 KB | does only step 8, which is a page of our own code |
| image-js with canny-edge-detector | MIT | 11.7 MB | size, and it is Canny |
| @techstark/opencv-js | Apache-2.0 | 14.7 MB | size |

**Size:** the prototype's tracer is 7.8 KB minified (3.5 KB zipped).
**Speed:** the first trace of a photo took 63 ms at medium and 97 ms at high on the development PC,
and up to 0.45 s with its processor slowed six times. Reading a 12-megapixel JPEG took 43 ms. So it
runs on the page itself, before the canvas is touched; no worker is needed.

## 6. Drawing it
After a drop or a paste, in this order:
1. **Read and trace.** The note says "Tracing your image…".
2. **Plan** with the seconds left, speed and brush of that moment. No lines, or an empty plan: the note
   says so, and the canvas is left alone.
3. **Clear, if the canvas isn't blank** (checked as in spec 01, "Draw another", step 7). That needs at
   least 10 s on the clock and the game's Clear control; otherwise the note says so and nothing is
   touched. Then the drawing under way, if any, is aborted and Clear is clicked. A canvas that still
   isn't blank gives "skribbl.io changed", as there.
4. **Draw** at once: status `drawing` from progress 0, then `done`.

- **The same stop rules as every drawing:** the turn's end, the switch, and your press on the canvas
  with "Stop when I draw" on. Each image is a run of its own (spec 01, "Runs"). If one of these happens
  while the image is still being read or traced, nothing is drawn.
- **The newest image wins:** one given while the last is being read or drawn takes its place.
- **No new status.** Until the drawing starts the status stays what it was.
- **The word stays on the missed-words list** (spec 07 §7): AutoSketch still has no drawing for it.

## 7. Setting: image detail
`imageDetail: "low" | "medium" | "high"` in `Settings` (spec 01), default `"medium"`, which also stands
in for a missing or invalid value.
- **In the popup:** a slider with three positions, "Image detail", below "Stop when I draw", with the
  level's name beside it.
- It counts for the next image. Moving it redraws nothing.
- Settings sync between browsers. A copy older than v1.3 on another computer drops the field when it
  saves its own settings; the slider is then back at medium.

## 8. Privacy and scope
- **PRD NFR6 stays:** nothing about the image is sent, stored or logged, not even that there was one.
- **Permissions:** none added (spec 05 §1).
- **The texts below go live with the feature** (T10.9), not before: the live privacy page and the
  listing of 0.3.0 must not describe something that isn't there.

**Privacy page**, under "What stays in your browser":
> **Images you drop or paste.** When there is no drawing for your word, you can give AutoSketch an
> image to draw. It is turned into lines in your browser. The image isn't sent anywhere and isn't
> kept. The lines are drawn on the game's canvas, so the other players see them.

The settings list there gains "image detail".

**Store listing**
- Description: "• No drawing for your word? Drop an image on the page, or paste one, and AutoSketch
  draws its outline. The image stays on your computer."
- Permission `storage`: "image detail" joins the settings.
- Host permission `https://skribbl.io/*`: "…; and, for a word it has no drawing for, take an image the
  user drops or pastes there and draw its outline."
- Data collected: "An image the user drops or pastes is processed in the browser only. It is never sent
  or stored."

## 9. Code
| File | What |
|---|---|
| `packages/shared/src/image/` | §4: `traceImage(raster, detail)` → lines; the levels |
| `packages/shared/src/settings.ts` | `imageDetail` |
| `apps/extension/src/image/read-image.ts` | file → small copy: the `<img>`, the limits, the halving |
| `apps/extension/src/skribbl/image-drop.ts` | §3's listeners: what came, an image or why not |
| `apps/extension/src/skribbl/image-note.ts` | §2: the note, the canvas's outline |
| `apps/extension/src/content/controller.ts` | §1's offer, §6's order |
| `apps/extension/src/popup/` | the slider, the `no-match` text |

## 10. Tests
- **Fixture images,** drawn by us with a script, no one else's pictures: circle, square, star, ring,
  cross, white heart on a color, two touching colors, a light ring on dark, two dots, and an empty
  one. PNG files; `pngjs` (MIT) reads them in the tests, as a dev dependency that never ships.
- **Tracer** (Vitest), at medium unless said:
  - **stroke bounds:** circle and square at most 2; two colors at most 4; the others at most 8; the
    empty one 0. (The prototype: 1, 1, 2, 1 to 5, and 0.)
  - **true to the shape:** every traced point is within 3% of the image's side of the real edge, and
    no part of the edge is farther than that from a line. (The prototype: 1.9% and 2.3% at most.)
  - a black outline gives one line, not two; a plain or transparent background gives no frame;
  - never more lines and dots than the level allows, and low never gives more than high;
  - the same result twice, and the input isn't changed;
  - a 320 px image of pure noise is done within 2 s. (The prototype: 0.26 s. This is against joining
    lines pair by pair.)
- **Fake page** (Vitest, spec 06 §2), with a stand-in for the image reader, since the test DOM can't
  read images:
  - a drop and a paste each draw: only the image's lines are on the canvas, inside it, none dropped
    by the throttle;
  - each text of §1, in its case, and the popup's;
  - an image over a drawing: cleared once, our pointer released first; under 10 s nothing is touched;
  - switch OFF, turn end and your own press: while tracing, nothing is drawn; while drawing, it stops
    within 50 ms;
  - no listener while OFF, or without an offer; no event of the page's own scripts counts;
  - a paste with plain text isn't touched;
  - nothing is sent to the background but the status.
- **Real browser, hidden** (`e2e/image-drop.ts`): the built extension on the fake page, served as
  `https://skribbl.io/` by the test. Real drops of each file type of §3, and a real Ctrl+V. In hidden
  Chrome the clipboard is the browser's own, so the computer's isn't touched *(seen 2026-12-24)*; check
  the same for Edge first.
- **Live,** in a private room: a word with no drawing, a dropped image; both players' canvases show it,
  only the drawer sees the note, and a right guess is taken.
- **By hand, once:** an image dragged from another website's window, in Chrome and Edge; an image file
  copied in the file manager and pasted; a pasted screenshot.
- **Mutation checks,** as in every milestone.

## 11. Later
- "Choose a file", for whoever can't drag or paste.
- The offer for other cases: the server can't be reached; or any word, to draw your own picture
  instead of ours.
- Fetching an image from its link (§3).
- Taking the background out of photos. A model for that, run in the browser, is several MB.
- A thinner brush at "high": with 10 px lines, fine detail runs together.
- Drawing the image again when the slider moves.
