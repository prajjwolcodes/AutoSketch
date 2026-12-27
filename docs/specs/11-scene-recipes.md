# Spec 11 — Scene recipes: rich drawings

*Status: **built (M11), not released yet** (T11.9). The format and its check, the layout, the composer and the
time rules are in `packages/shared/src/scene/` and `planSchedule`; 75 recipes are written by hand (the
prototype's 25 and batch 1, no more for now); every drawing has a category and colours, and the recipes by
rule follow from them (§8b); there are pages to look at, and the colour review (§9). Since 2026-12-27 the API
serves the recipes (§11) and the extension draws them (§10).*

Today AutoSketch draws a word as a black outline. A **recipe** says how to make a picture of it: which
drawing is the subject, what colours go in it, what stands around it. AutoSketch then draws a yellow
sun over grass, not a black circle with lines. Everything comes from what we have: library drawings,
the game's 26 colours, its brush and its fill tool.

## Decisions
Numbers 5, 6, 7, 8, 10 and 11 are the user's (2026-12-24 to 27); the others wait for approval.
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
   its own rule: it may reach the edges, but never rise above its line. *(Confirmed.)*
6. **The palette and the fill's tolerance live in `packages/shared`,** where the check and the composer
   need them. CLAUDE.md wants all game constants in the extension's `selectors.ts`. These two are the
   exception, written into that rule. *(Confirmed, 2026-12-27.)*
7. **Combination turns get the two subjects with their fills only,** each in its half, on plain white
   (§10). Two backgrounds side by side don't make one picture. *(Confirmed.)*
8. **Recipes are written by hand for the most picked words, 50 at a time, and made by rule for the
   others** (§8). What has neither a category nor a colour stays an outline. No AI service is
   used: no key, no cost, nothing sent anywhere. *(The user's decision; batch 1 is the last by hand for
   now.)*
9. **Only new versions of the extension get scenes** (§11): installed older ones go on as before.
10. **The category and the colours belong to a drawing, not to its word** (§8b). A word can have pictures of
    two things, and "Draw another" switches between them. What a word itself says counts only for a drawing
    about which nothing is known. *(The user's decision.)*
11. **A borrowed picture gets the word's own scene** (§8b). "Starfish" is drawn as a star, and is in the sea,
    not in the night sky. The colours stay the picture's. *(The user's decision, 2026-12-25.)*

## 1. What you see
- With **Drawing style = Rich** (the default), a drawing with a recipe is drawn as a scene. One without is
  drawn as today.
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
  "drawings": ["6158540462882816"],  // which of its drawings it is for, in order of preference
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
- **`drawings` must be given with a subject,** and the recipe is for those drawings alone. The same word
  can have pictures of two things, so one that isn't named never gets this scene. A prop may go without:
  then any of its word's drawings will do.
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
- **The drawing:** of those that the recipe names, the first whose fills all find a closed area; if none
  does, the one with the most. Never another drawing of the word: if the library has none of those named,
  `drawing` is null, and the scene isn't for drawing.
- **For one drawing:** `recipeFor(drawing, recipes)` gives the first recipe that names the drawing, for that
  drawing alone. Null means that it stays an outline.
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

| | Which | Recipe | Drawable words |
|---|---|---|---|
| §8a | the most picked words, 50 at a time | written by hand | 73 |
| §8b | every other drawing in a category or with a known colour | made by rule | 2,391 |
| §8c | the rest | none: today's outline | 84 |

- **A recipe by hand goes before one by rule,** for the drawings that it names. The word's other drawings
  get theirs by rule.
- **Two of the 75 by hand aren't counted here,** birthday cake and police car: the user asked for them, but they
  aren't in our word list.
- **If the check (§2) finds a problem** in a recipe of either kind, the recipe is dropped and logged.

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

**Batch 1** is ranks 1 to 53 without *neck* and *hulk* (no drawing) and *ring* (rejected). It is the last for
now *(the user, 2026-12-24)*.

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
`makeRules` in `scripts/recipes/src/rules.ts` makes the recipes from the tables in `scripts/recipes/data/`.

**Every drawing has a category and colours of its own,** with one exception below: borrowed pictures. "Bat"
has 29 doodles of the animal and one of a bat for cricket; "nut" has an icon of each kind. With one entry for
the whole word, "Draw another" would put the second picture into the first one's scene.

1. **`drawings.json`: category → its drawings, each with one or two colours or `"none"`.** All 2,037 icons
   and 320 Quick, Draw! categories that a drawable word can show are in it. An entry is for one of these:
   - an icon: `tabler:nut`;
   - all doodles of a Quick, Draw! category: `quickdraw:bat`;
   - a single doodle that shows something else, or needs other colours: `quickdraw:bat/6000013987545088`.
     47 so far. It goes before the entry for all of them.
2. **`words.json` (category → words) and `colours.json` (word → colours):** the same for each word. They
   count for a drawing that `drawings.json` doesn't have, such as an icon that a later set brings, and the
   category also for a borrowed picture. Of the 2,548 drawable words 2,462 are in a category, each with its
   colours or `"none"` (187), and 86 in none.
3. **`templates.json`: one template for each of the 48 categories:** two backgrounds to choose from, the
   ground, a horizon, whether the subject floats, props and details, and the colours that are usual for the
   category. The list is in [the report](../reports/categories-m11.md).
4. **`review/rejects.json`:** what the user rejected in the colour review (§9a).

**How they were filled:**
- **Categories:** the icon sets have some for 1,758 of the words, but many are as broad as "Objects", and
  Quick, Draw! and Game Icons have none. The specific ones gave a first guess for 811 of 1,858 pictures. Every
  picture was then placed by hand, and on 2026-12-25 the 1,303 borrowing words once more: 62 had only copied
  their picture's category.
- **Colours:** only the obvious ones: a pig is pink. The first is the main one, the second is for the smaller
  areas. `"none"` means that somebody looked, and nothing is obvious. All pictures were then drawn and
  looked at, and about 110 entries corrected.

**The rules:**
- **Which drawings get a recipe:** every icon; of a word's 30 doodles the first 8 with something to colour,
  and every one with an entry of its own. The other doodles stay outlines.
  - "Something to colour" is closed areas of at least 10% of the doodle's box, and at least half of what the
    word's best doodle closes. If no doodle has that, the first 8 count.
  - An entry or a reject never changes which are the first 8. Otherwise correcting one doodle would bring in
    another that nobody has looked at. A doodle that leaves the data (spec 04 §2a) does change them.
- **One recipe for all of a word's drawings with the same category and colours.** It names them.
- **One colour** goes into every closed area. **Two:** the first into the largest, the second into the
  others.
- **No colour of its own:** the category's usual ones (skin for `person` and `body`, yellow for `face`,
  green for `map`), otherwise white. White has to be filled too: the background's colour comes first, and
  would show through.
- **The background** is the category's first colour that the subject doesn't have itself. If it has
  both, the first.
- **No tree beside a tree:** a prop with the subject's own picture is left out.
- **A colour but no category:** the subject in its colours, on white, with nothing around it.
- **Neither:** no recipe.
- **Rejected colours:** the category's usual ones instead, then white, then an outline. **A rejected scene:**
  the subject in its colours, on white.

**Which gives** 4,529 pictures: 4,304 in colours of their own, 145 in the usual ones, 37 in white, and 43 that
close nothing and only get their surroundings. They show 4,253 drawings, since a borrowed one can be in two
scenes.

**Pictures of two things:** 16 words have drawings in different categories: bat, blackberry, blind, cricket,
france, joker, keyboard, mouse, nail, nuclear, nut, school, tablet, talk, university, warehouse.
[The report](../reports/categories-m11.md) says which drawing belongs where.

**Borrowed pictures** *(the user, 2026-12-25)*. 1,303 words are drawn with a picture of something else: an alias
gave it (spec 04 §3), or the last word of a phrase ("crab cake" a cake).
- **The scene is the word's own,** from `words.json`, for all of its drawings. So such a word is never one of the
  16 above: "high school" is in town whichever picture it shows.
- **The colours are the picture's** *(confirmed by the user, 2026-12-25)*. They belong to its areas, and the
  word's own could be for others. So a starfish is a yellow star.
- **For most the two agree.** 69 words are in another category than their picture; the report lists them.
- **The singular or plural of a picture's name isn't borrowing:** "drum" is drawn with the doodles of "drums".
- **A word with no place of its own keeps its picture's:** "slow", drawn as a snail, is with the insects. So does a
  country that is drawn as one of its landmarks.
- **A rejected scene is only that one** (§9a): a star that is wrong in the sea can stay in the night sky. Rejected
  colours are gone from both.

**What rules can't do:**
- **Know which area is the beak.** Many drawings get a single colour, and an unusual one can get its two
  colours the wrong way round.
- **Tell a leg from the space between two legs.** The ground's line closes both, and a leg or a trunk needs
  the fill. In about 100 pictures such a space is large enough to be seen. It stays like that; the user rejects
  the worst in the colour review *(the user, 2026-12-25)*.

### 8c. Outline only
- **Neither category nor colour:** 86 words, two of them with a recipe by hand: signs, shapes, words that say
  an action or a smell. A colour in the table is enough to take a drawing out of this group.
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
  words drawn by rule, and all of its words. It also writes `docs/reports/categories-m11.md`, which is
  committed: the same without pictures, and the words whose drawings don't all belong together (§8b).
- **`pnpm --filter recipes colours`** writes `colours.html`, the colour review as a file.
  **`pnpm --filter recipes review`** serves it (§9a). `--words=bat,mouse` picks words in both.
- **Skipped fills:** none in the 75 recipes by hand and the 96 examples. Three in the 4,529 pictures by rule:
  slits of sky between the subject and the wavy ground, better left alone. An area that `rest` finds open
  isn't counted; one candle flame of the cake stays white that way.
- **The pictures are what the game would show.** Our canvas (`game-canvas.ts`) was compared with the
  game's own script, offline in a hidden browser: 40 rounds of random strokes and fills and all 75
  scenes by hand, without one differing pixel (spec 02 §5a).
- **In a live room** (T11.8, 2026-12-27) the player who guesses saw the same pixels as these pictures.

### 9a. The colour review (`pnpm --filter recipes review`, `scripts/recipes/review/rejects.json`)
**What it shows:** every drawing that a recipe by rule names, in its scene, drawn from the recipe by the
composer. 2,462 words on 1,842 cards with 4,529 pictures, by category; drawing them takes about two minutes.
- **Words with the same drawings share a card,** if they are in the same scene. Each recipe is a
  row, so where a word has pictures of two things, each has its own.
- **A row says** its colours, whose they are if not the drawing's own ("usual here", "no obvious colour"), and
  its category.
- **A card says** how many of the doodles it shows, which icons stay outlines, which of the words have a
  picture from another category, and which have a recipe by hand too.
- **Find and Show:** a word; one category; only cards with pictures of two things, with a picture
  from another category, with two colours, with white or usual colours, or with a reject.

**Deciding:** click a picture if its colours are wrong, the colours above it if they are wrong for the whole
row, or the scene if the surroundings don't fit. A second click takes it back. The row then says what the
drawing gets instead.

**Saving** is the icon review's (spec 08 §8), by the same code: a draft in the browser, and a save only over
the list that the page loaded, on 127.0.0.1:3201 only. Opened as a file, the page downloads
`rejects.json`, to move into `scripts/recipes/review/`.

```json
{
  "version": 1,
  "colours": [
    "quickdraw:panda = White + Black",
    "tabler:nut = Gray"
  ],
  "scenes": [
    "tabler:nut = workshop"
  ]
}
```
- **An entry says what was wrong with a drawing,** not only that something was. The same colours never come
  back for it. Others can be tried, and are then on the page again.
- **`quickdraw:bat` is for all of the category's doodles,** `quickdraw:bat/6000013987545088` for one.
- **Every recipe by rule honours the list,** also when the recipes are made again. What is rejected stays on
  the page, marked.
- **Only the user takes an entry off,** as with the icons.
- **The first export (2026-12-25) is empty:** it rejects nothing. After another one, run
  `pnpm --filter recipes build-data` (§11), so that the API serves the change, and `categories`.

## 10. In the extension *(T11.6 and T11.7, 2026-12-27)*
The messages, the cache and the turn's steps are in spec 01, the driver and which picture comes first in
spec 03 §5–6, the popup's row in spec 05 §2.
- **Who does what:** the background worker fetches the recipe and its parts and composes the scene,
  so the game's page never waits for it. The content script draws the steps.
- **The driver** (spec 03 §5) chooses a colour (`pointerdown` on the swatch with that background colour, as for
  black) and the fill tool, and presses once for a fill. It reads the canvas and does §5's check (`mayFill`)
  before each press: the pressed pixel must be white, or have the colour that this fill is meant to cover,
  and the area must be as safe on the real canvas as it was on ours.
- **The fill tool is chosen only for the press itself.** Right after it, before any wait, the brush is chosen
  again. So at no moment can your own press be a fill.
- **The switch, stop when I draw, and the end of the turn** work as today: everything stops at once.
- **The toolbar goes back to brush, black and the drawing's size** when a scene ends, and inside every
  stop, before your own press reaches the game. So your first line is black, wherever the scene was.
- **If you draw during the start delay,** nothing is drawn, as today. So a scene always starts on a
  blank canvas.
- **Which drawing comes first:** those that a recipe by hand names, then those that one by rule names, then
  the rest, as outlines. Within each, as today: doodles at random without repeats, icons in their order
  (spec 03 §6).
- **The scene is the one for the word and the drawing** (`recipeFor`, §6). A bat for cricket doesn't get the
  night and the moon of the other bat, and a star that is a starfish gets the sea. So the recipes are looked up
  by the word, not by the drawing alone.
- **"Draw another"** clears the canvas and draws the next drawing, in its own scene. If a word has only one,
  the button says so as today.
- **Combination turns:** decision 7.
- **The setting:** a row "Drawing style: Simple / Rich" in the popup, `drawingStyle` in the settings,
  default Rich. Simple is the outline with the same events on the page as before M11.
- **If anything about a scene fails** (no recipe, no parts, an invalid answer, a canvas of another size than
  the scene was made for, a colour or tool missing from the toolbar), the word is drawn as an outline.
- **Not built, because nothing asks for it:** two versions of a scene for one drawing. "Draw another" goes to
  the next drawing.

## 11. In the API *(T11.5, 2026-12-27)*
- **`GET /api/v1/drawing`** has a parameter `scene=1`, for use with `all=1` (spec 04 §4). With it, the answer
  also has the word's recipes and the drawings of their parts, 1 to 4 KB more for most words.
- **The data** is `apps/api/public/data/scenes/`: the recipes of 2,501 words by first letter, as for the icons;
  `parts.json`, how the usual things look with their drawings; and `index.json` with `version`, `dataHash` and the
  number of words. 1.2 MB in all.
- **`pnpm --filter recipes build-data`** (about 20 s) writes them from the recipes by hand, the tables, the
  user's rejects and the served drawings. The same input gives the same files. Run it after any change to
  those; a test compares the committed files with what the tables give.
- **2,501 words** are the 2,464 of §8 and 37 that aren't in our word list: two with a recipe by hand, and Quick,
  Draw! categories by their own names, for words that are drawn with such a doodle.
- **`GET /api/v1/resolve` stays as it is.** The plan was a `scene=1` there too, for words that have only a
  scene. There are none: each of the 75 words with a recipe by hand has drawings as well. `build-data` stops
  with an error if that changes.
- **`GET /api/health`** has the scenes' hash. The extension drops its cache when a hash changes (spec 01).
- No new permission, no new data sent.

## 12. Tests
- **`packages/shared`:** the palette; the brush's stamps and the fill's rules; areas; every reason that
  a recipe is refused; slots, and standing on a wavy ground; the order, the skipped fills, the ground, a
  hull in the water, which drawing, and none that isn't named; the recipe for one drawing; parts and copies;
  `planSchedule` with numbers and changes.
- **`scripts/recipes`:** the prototype's 25 and batch 1's 50 recipes and the parts book pass the check, name
  only drawings that exist, and give scenes without a skipped fill, within the time at both speeds; the
  printed areas are those that fills find; every mistake that the tables can have; which words borrow their
  picture; each rule of §8b, with one word's drawings in two categories, with borrowed pictures, with single
  doodles and with rejects; words on the reject list get
  nothing; the committed report is what the tables say; what the pages show, and what a click on them
  rejects.
- **`scripts/icons`:** the parts that the reviews share: the list, the server, merging and drafts.
- **`apps/api`:** spec 04 §6.
- **`apps/extension`:** the fake page fills (spec 06 §2), and shows for a whole scene what the composer says;
  a stop at every kind of step leaves brush, black and the size, before the user's own press arrives; a gap in
  a line that only the real canvas has skips the fill; Simple sends the same events as before; every way back
  to the outline; which picture comes first; the cache, and when it is emptied; OFF does nothing.
- **Live:** `pnpm --filter extension e2e:m11` (spec 06 §3).

## 13. Later
- Recipes for Combination turns with one shared background.
- Colours for the image that you drop or paste (spec 09).
