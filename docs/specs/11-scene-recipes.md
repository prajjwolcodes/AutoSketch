# Spec 11 — Scene recipes: rich drawings

*Status: **proposed 2026-12-24 (M11), waiting for the user's review.** How the recipes are made (§8) is
the user's decision of the same day: by hand and by rule. Built so far: the format and its check, the
layout, the composer and the time rules in `packages/shared/src/scene/` and `planSchedule`; 75 recipes
written by hand (the prototype's 25 and batch 1); the categories with their templates; preview pages
(§9). Nothing in the extension or the API uses them yet (§10, §11).*

Today AutoSketch draws a word as a black outline. A **recipe** says how to make a picture of it: which
drawing is the subject, what colours go in it, what stands around it. AutoSketch then draws a yellow
sun over grass, not a black circle with lines. Everything comes from what we have: library drawings,
the game's 26 colours, its brush and its fill tool.

## Decisions
Number 8 is the user's; the others wait for approval.
1. **The background's colour goes first,** then the subject, its fills, the ground and what surrounds
   it, the details (§3). On the blank canvas that colour is one press and can't go wrong. If time is
   short, things are left out from the end, and the background goes last of all.
2. **More fields than the request had** (§2): which of a word's drawings a recipe fits, a place inside a
   drawing (`{ x, y }`), a subject in the air, a horizon behind the ground, snow as a ground, a line
   colour and thickness. Each was needed by at least one of the prototype's 25.
3. **A parts book** (§2a): how the usual props look, once for all recipes. A cloud is white everywhere
   without every recipe saying so.
4. **`top` means standing on the subject:** the snowman's hat, the tree's star, the police car's light.
5. **The fill limit is 45% of the canvas** (§5): the largest place a subject can have. The ground has
   its own rule: it may reach the edges, but never rise above its line.
6. **The palette and the fill's tolerance live in `packages/shared`,** where the check and the composer
   need them. CLAUDE.md wants all game constants in the extension's `selectors.ts`. These two would be
   the exception, written into that rule.
7. **Combination turns get the two subjects with their fills only,** each in its half, on white (§10).
   Two backgrounds side by side don't make one picture.
8. **Recipes are written by hand for the most picked words, 50 at a time, and made by rule for the
   others** (§8). A word without a category and without a colour stays an outline. No AI service is
   used: no key, no cost, nothing sent anywhere. *(Decided by the user, 2026-12-24.)*
9. **Only new versions of the extension get scenes** (§11): installed older ones go on as before.

## 1. What you see
- With **Drawing style = Rich** (the default), a word with a recipe is drawn as a scene. A word without
  one is drawn as today.
- With **Simple**, every word is drawn as today.
- Nothing else changes: the switch, the start delay, the speeds, stopping when you draw, "Draw
  another" (§10).
- An image that you drop or paste (spec 09) is drawn as before, in black lines.

## 2. The format
`parseRecipe(value, isLibraryWord)` in `packages/shared/src/scene/recipe.ts` checks a recipe and gives
every problem it finds, in words. A field it doesn't know is a problem too.

```jsonc
{
  "word": "snowman",                 // normalized (spec 04 §3)
  "subject": "snowman",              // a library word; may be left out, see below
  "drawings": ["6158540462882816"],  // which of its drawings, in order of preference
  "fills": [{ "region": "largest", "colour": "White" }, { "region": "2nd", "colour": "White" }],
  "line": "Black",                   // the outline's colour; black if left out
  "floats": false,                   // true: in the air or under water, not standing on the ground
  "background": { "colour": "Skyblue", "ground": "snow", "horizon": "none" },
  "props": [{ "word": "christmas tree", "slot": "ground-left", "scale": 1 }],
  "details": [
    { "word": "top hat", "slot": "top", "scale": 0.8, "at": { "x": 0.42, "y": 0 } },
    { "primitive": "snow", "slot": "around", "count": 30, "scale": 1 }
  ]
}
```

- **`region`** names a closed area of the outline: `largest`, `2nd`, `3rd` by size; `rest` for every
  one not filled yet; or `{ x, y }`, the area at or nearest to that place in the drawing's own box
  (0, 0 is its top left, 1, 1 its bottom right).
- **By place is safer than by size.** In one doodle of a house the largest area is the wall, in
  another the roof. So a recipe gives places, or lists the drawings it was made for.
- **`colour`** is one of the palette's 26 names (spec 02 §6b).
- **`ground` and `horizon`:** `grass`, `sand`, `water`, `road`, `floor`, `snow`, `none`. A horizon is a
  second band behind the ground: the sea behind a beach.
- **A prop or detail** has a `word` from the library or a `primitive` (§4), a `slot` (§4) and a `scale`
  (0.05 to 2; 1 fills the slot; on the subject it is a share of the subject's size). It may have:
  - `count` (up to 40), in `around` and `on-subject` only;
  - `at`, a place on the subject, for `on-subject` and `top`;
  - `pen`, a brush size, and `drawings`, `fills` and `line` as above.
- **No subject:** the scene is just its props, and the first of them counts as the subject. "Beach" is
  an umbrella, the sea, a palm tree, a crab. A word with such a recipe counts as covered.
- **Limits:** 8 fills, 8 props, 8 details.
- **Library words** are those that the API draws, by the API's own resolver (spec 08 §2). A word on
  the reject list isn't one, whatever source could draw it.

### 2a. The parts book
`scripts/recipes/data/parts.json`: for each usual prop, the drawings that look right small, and their
fills. 133 so far: sun, cloud, tree, flower, bird, star, moon and so on.
- A recipe that says nothing about a prop's look gets the book's.
- What the recipe does say wins. If it names other drawings but no fills, the book's fills are not
  used: they were made for the book's drawings.

## 3. Layers
`composeScene` gives the steps in this order. A lower number stays longer when time is short (§7).

| Order | Layer | Number |
|---|---|---|
| 1 | background colour: one press of the fill tool on the blank canvas (none for white) | 2 |
| 2 | the subject's outline, in the subject's brush as today | 0 |
| 3 | the subject's fills | 1 |
| 4 | the ground: a line, then a fill below it | 3 |
| 5 | the props, each its outline and its fills | 4, 5, … |
| 6 | the horizon, behind them | next |
| 7 | the details | next, one each |

- **The ground's line stops at the subject.** It is drawn only through open background, so it doesn't
  cross a wheel or a hull, and a hull in the water stays one area to fill.
- **It can close an outline.** A tree's trunk is often open at the foot. Such a fill waits until the
  line is drawn.
- **What stands on the ground stands on its line.** Grass, sand and snow have a wavy line, so a drawing
  is let down to the lowest point of the waves under it. Otherwise a foot could hang above the line,
  and the fill of an open trunk would run out.
- **Props use a thinner brush (4),** so the subject stands out.

## 4. Where things go
Slots are boxes on the canvas, as shares of its width and height. `fitStrokes` (spec 03 §2) puts each
drawing in its box, as large as it fits.

| Slot | Left | Top | Right | Bottom | |
|---|---|---|---|---|---|
| `main` | 0.21 | 0.13 | 0.79 | 0.80 | the subject, standing on the ground |
| `sky-left` | 0.02 | 0.03 | 0.20 | 0.25 | |
| `sky-right` | 0.80 | 0.03 | 0.98 | 0.25 | |
| `ground-left` | 0.02 | 0.50 | 0.20 | 0.80 | stands on the ground |
| `ground-right` | 0.80 | 0.50 | 0.98 | 0.80 | stands on the ground |
| `top` | 0.36 | 0.01 | 0.64 | 0.12 | on the subject's highest point; here without a subject |
| `on-subject` | | | | | on the subject, at `at` |
| `around` | | | | | copies in free places |

- **The subject's box changes with the scene:** taller without a ground (0.12 to 0.88), higher if it
  floats (0.10 to 0.74), lower at the top (0.22) if something stands on it. In water it sinks by 0.05.
- **The ground's line** is at 0.80 of the height, a horizon at 0.60.
- **Nothing runs into anything:** a prop that would touch what is there is drawn smaller, down to half
  its size.
- **Copies** go to free places, as far apart as they can: in the open background, waves on the water,
  copies on the subject inside its first fill. A seed decides where, so one seed always gives the same
  picture.
- **Primitives,** the marks that we draw ourselves: `waves`, `rain`, `snow`, `motion-lines`, `sparkle`,
  `dots`. The ground's line is one too, drawn by naming a ground. They are a field of their own
  because "rain" and "snow" are also library words.

## 5. Fills, safely
A fill that runs out through a gap paints the whole canvas. So before every press:
1. Take the canvas's pixels and work out what the press would fill, by the game's own rule
   (spec 02 §5a).
2. **Skip it if that reaches the canvas's edge, or covers more than 45% of it.**
3. **The ground:** skip it if that rises above the ground's line. It has to reach the edges.
4. The background's colour needs no check on a blank canvas. If the canvas isn't blank, it is left
   out.

This happens twice. The composer does it on its own copy of the canvas, and only gives out presses that
are safe. The driver does it again on the page's real canvas, right before each press (§10): a line may
have gone differently, or you may have drawn something.

A skipped fill leaves its area as it was, and the drawing goes on.

**Where to press:** the pixel of the area that is farthest from any line. Areas under 60 pixels or
less than 3 deep are left alone.

**How often an outline is closed at all:** 254 of the 345 Quick, Draw! categories have 10 or more
drawings (of 30) with a closed area worth filling, 62 have 3 to 9, 16 have one or two, and 13 none:
elbow, knee, nose, stairs, grass, snowflake, zigzag, beach, squiggle, stethoscope, animal migration,
line and stitches. Those can still get a scene around them.

## 6. Composing a scene
`composeScene(recipe, options)` in `packages/shared/src/scene/compose.ts` gives the steps, the fills it
skipped and why, the parts it left out, the drawing it used, and how the canvas will look.
- **The drawing:** the first in the recipe's order whose fills all find a closed area; if none does,
  the one with the most.
- **Without a drawing** for a part, the scene goes on without the part.
- **Time:** 0.13 s per scene on average on the user's laptop, 0.3 s at most, for an 800×600 canvas.
- **Size:** about 14 KB minified. The extension is at 80 KB of 300.
- **More than one drawing fits most recipes,** which "Draw another" needs. Of 30 drawings each: pizza
  30, boat 27, campfire 26, sun, car, cat and snowman 24, fish and police car 20, lighthouse 18, ice
  cream 16, house and apple 11, bee 8, flower 7, tree and cake 5. Icon words have fewer drawings:
  rocket 5 of 5, Christmas tree and island 2 of 2, volcano 1 of 4.

## 7. Time
`planSchedule` (spec 03 §3) gets each step's number from §3 and whether another colour, tool or size
is chosen for it.
- **A change costs time:** 30 ms at Fast, 200 to 400 ms at Natural.
- **The budget is today's:** 60% of the time left.
- **If a scene is too long,** the highest number goes first, all steps of it together, until it fits:
  details, horizon, props, ground, background. Nothing is simplified before that.
- **Then today's rules** for the subject and its fills: simpler lines (1, 2, 4, 8 px), then without
  the shortest strokes. A fill is a single press, so the fills go before any line.

**The 25 words** take 3.3 to 8.6 s at Fast (0.8 to 2.3 s today) and 13 to 30 s at Natural. A usual turn
of 80 s allows 48 s, so nothing is left out. Batch 1's 50 take 2.8 to 9.6 s and 9 to 34 s. The snowman
starts to lose parts at about 8 s on the clock; with 3 s left you still get him, the sky and the snow he
stands on.

A scene of the 25 is 46 presses on average (70 at most), with 13 fills and 17 changes, and up to 500
commands to the game's server. The game sends at most 160 per second (spec 02 §5).

## 8. Making the recipes
Three groups, decided by the user on 2026-12-24. No AI service is called, neither here nor by the API or
the extension.

| | Words | Recipe |
|---|---|---|
| §8a | the most picked words, 50 at a time | written by hand |
| §8b | every other drawable word with a category or a known colour | made by rule |
| §8c | the rest | none: today's outline |

A recipe by hand always goes before one by rule. If the check (§2) finds a problem in a recipe of either
kind, the recipe is dropped and logged.

### 8a. By hand, in batches of 50
**Which words first.** Our word list is in random order, so its order says nothing. We use the
[Skribblio Word Bank](https://github.com/wlauyeung/Skribblio-Word-Bank) (MIT; file
`words_en_v1.0.0.json`, commit `1702cddfc72e`, SHA-256 `6234cb06a3ea…`), whose field `picked` counts, as
we read it, how often players picked a word. The project doesn't explain the field. All 3,689 of our
words are in it. Words without a drawing and words on the reject list are passed over, as are words that
already have a recipe. The file isn't in this repo.

**The ranking is very flat:** 55,583 picks in all, 40 for the first word, 14 for the middle one.

| The first | 50 | 100 | 300 | 1,000 | 2,000 words |
|---|---|---|---|---|---|
| Share of all picks | 3% | 6% | 16% | 45% | 74% |

So no batch covers much of a game by itself, and most turns will show a recipe by rule.

**Batch 1** is ranks 1 to 53 without *neck* and *hulk* (no drawing) and *ring* (rejected).

**Before writing a recipe,** its drawings' closed areas are printed as text:

```
$ pnpm --filter recipes regions --words=house --first=1
house: 30 drawings
  [0] 5641029552177152: 2 closed
       1   49.3%  box 0.05,0.32 to 0.98,0.99  centroid 0.50,0.67  press 0.50,0.66
       2   11.8%  box 0.03,0.02 to 0.78,0.33  centroid 0.40,0.21  press 0.38,0.16
```

- That is each area's rank, its share of the drawing's box, its own box, its centre, and the spot that a
  press would use. All places are in the drawing's own box, as in `{ x, y }` regions.
- The areas are the composer's own (`outlineOf`, `closedAreas`), with the ground's line under the
  drawing. So a printed rank or place is the one that a fill finds. `--ground=none` and `--floats` are for
  drawings that don't stand on one, `--drawings=0,3` picks drawings.

Then the picture is looked at, and corrected if a colour is in the wrong place.

**Files:** `scripts/recipes/data/recipes/prototype.json` (25) and `batch-1.json` (50). A word may be in one
of them only.

### 8b. By rule
`ruleRecipe` in `scripts/recipes/src/rules.ts` makes a recipe from three tables in
`scripts/recipes/data/`:

1. **`words.json`: category → words.** All 2,548 drawable words: 2,460 in 48 categories, 88 in `none`. The
   icon sets have categories for 1,758 of the words, but many are as broad as "Objects", and Quick, Draw!
   and Game Icons have none. The specific ones gave a first guess for 811 of the 1,858 pictures; every
   picture was then placed by hand.
2. **`templates.json`: one template per category:** two backgrounds to choose from, the ground, a horizon,
   whether the subject floats, props and details, and the colours that are usual for the category. The
   list is in [the report](../reports/categories-m11.md).
3. **`colours.json`: word → one or two colours,** the main one and that of the smaller areas. Only for
   obvious ones: a pig is pink. *So far it holds only the 57 words that the categories page shows; the
   rest comes after the user's review of the templates (T11.4).*

**The rules:**
- **One colour** goes into every closed area. **Two:** the first into the largest, the second into the
  others.
- **No colour of its own:** the category's usual ones (skin for `person` and `body`, yellow for `face`,
  green for `map`), otherwise white. White has to be filled too: the background's colour comes first, and
  would show through.
- **The background** is the category's first colour that the subject doesn't have itself. If it has
  both, the first.
- **No tree beside a tree:** a prop with the subject's own picture is left out.
- **Which drawings:** those whose closed areas cover at least 10% of their box and at least half of what
  the word's best drawing closes; the library's order, 8 at most.
- **A colour but no category:** the subject in its colours, on white, with nothing around it.

**What rules can't do:** know which area of a drawing is the beak. Many drawings get a single colour, and
an unusual drawing can get its two colours the wrong way round.

### 8c. Outline only
- **Neither category nor colour:** the 88 words in `none`: signs, shapes, words that say an action or
  a smell. A colour in the table is enough to take a word out of this group.
- **Words without a drawing:** 1,138. Rules give them nothing. A batch by hand may give one a scene
  without a subject (§2).
- **The 3 words on the reject list** get no recipe of either kind, whatever the tables say.

## 9. The pages to look at
Local files, gitignored. Nothing on them is loaded from the network.
- **`pnpm --filter recipes preview --batch=1`** writes `scripts/recipes/out/batch-1.html`. For each word:
  today's outline next to the rich picture, the time each takes at Fast and Natural, and the skipped
  fills. Without `--batch` it writes all recipes by hand to `preview.html`, which also shows one scene
  with less and less time; `--words=sun,cat` picks words.
- **`pnpm --filter recipes categories`** writes `categories.html`: each category with its template, two
  words drawn by rule, and all of its words. It also writes the list without pictures,
  `docs/reports/categories-m11.md`, which is committed.
- **Skipped fills in the 75 recipes and the 96 examples: none.** An area that `rest` finds open isn't
  counted; one candle flame of the cake stays white that way.
- **The pictures are what the game would show.** Our canvas (`game-canvas.ts`) was compared with the
  game's own script, offline in a hidden browser: 40 rounds of random strokes and fills and all 75
  scenes by hand, without one differing pixel (spec 02 §5a).
- **Not tried yet:** a live room, with a second player watching (T11.8).

## 10. In the extension *(not built)*
- **Who does what:** the background worker fetches the recipe and its parts and composes the scene,
  so the game's page never waits for it. The content script draws the steps.
- **The driver** (spec 03 §5) learns to choose a colour (`pointerdown` on the swatch with that
  background colour, as for black today) and the fill tool, and to press once for a fill. It reads the
  canvas and does §5's check before each press.
- **The switch, stop when I draw, and the end of the turn** work as today: everything stops at once.
- **The toolbar goes back to brush, black and the drawing's size** when a scene ends, and inside every
  stop, before your own press reaches the game. Otherwise your first line could be a fill of the whole
  canvas.
- **If you draw during the start delay,** nothing is drawn, as today. So a scene always starts on a
  blank canvas.
- **"Draw another"** clears the canvas and draws the next recipe variant with the next drawing that
  fits it. If a word has one of each, the button says so as today.
- **Combination turns:** decision 7.
- **The setting:** a row "Drawing style: Simple / Rich" in the popup, `drawingStyle` in the settings,
  default Rich.
- **If anything about a scene fails** (no recipe, no parts, an invalid answer), the word is drawn as
  today.

## 11. In the API *(not built)*
- **`GET /api/v1/drawing`** gets a parameter `scene=1`. With it, the answer also has the word's
  recipes and the drawings of their parts, from static files like the icons'. That is 2.5 KB more per
  scene (1.1 KB compressed), 4.6 KB at most.
- **`GET /api/v1/resolve`** gets the same parameter: a word with only a scene counts as drawable.
  Without it the answer stays as it is, because 0.3.0 and older can't draw a scene and would highlight
  a word in vain.
- No new permission, no new data sent.

## 12. Tests
- **`packages/shared`:** the palette; the brush's stamps and the fill's rules; areas; every reason that
  a recipe is refused; slots, and standing on a wavy ground; the order, the skipped fills, the ground, a
  hull in the water, which drawing, parts and copies; `planSchedule` with numbers and changes.
- **`scripts/recipes`:** the prototype's 25 and batch 1's 50 recipes and the parts book pass the check, name
  only drawings that exist, and give scenes without a skipped fill, within the time at both speeds; the
  printed areas are those that fills find; every mistake that the tables can have; each rule of §8b;
  words on the reject list get nothing; the committed report is what the tables say; what the pages
  show.
- **Later, with §10 and §11:** the fake page learns to fill; a stop at every kind of step leaves brush
  and black; a gap in a line that only the real canvas has skips the fill; OFF does nothing; the live
  checks.

## 13. Later
- Recipes for Combination turns with one shared background.
- Colours for the image that you drop or paste (spec 09).
