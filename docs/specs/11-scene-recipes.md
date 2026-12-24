# Spec 11 — Scene recipes: rich drawings

*Status: **proposed 2026-12-24 (M11), waiting for the user's review.** Built so far: the format and its
check, the layout, the composer and the time rules in `packages/shared/src/scene/` and
`planSchedule`, 25 recipes written by hand, and a preview page (§9). Nothing in the extension or the
API uses them yet (§10, §11), and no recipe has been generated (§8).*

Today AutoSketch draws a word as a black outline. A **recipe** says how to make a picture of it: which
drawing is the subject, what colours go in it, what stands around it. AutoSketch then draws a yellow
sun over grass, not a black circle with lines. Everything comes from what we have: library drawings,
the game's 26 colours, its brush and its fill tool.

## Decisions to approve
1. **The background's colour goes first,** then the subject, its fills, the ground and what surrounds
   it, the details (§3). On the blank canvas that colour is one press and can't go wrong. If time is
   short, things are left out from the end, and the background goes last of all.
2. **More fields than the request had** (§2): which of a word's drawings a recipe fits, a place inside a
   drawing (`{ x, y }`), a subject in the air, a horizon behind the ground, snow as a ground, a line
   colour and thickness. Each was needed by at least one of the 25.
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
8. **Recipes are generated with an AI model, once, offline** (§8, option a), after a trial with 100
   words. About $80 for all words; it needs the user's API key.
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
fills. 35 so far: sun, cloud, tree, flower, bird, star, moon and so on.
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
  cross a wheel or a hull.
- **It can close an outline.** A tree's trunk is often open at the foot. Such a fill waits until the
  line is drawn.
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
- **Size:** about 13 KB minified. The extension is at 80 KB of 300.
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
of 80 s allows 48 s, so nothing is left out. The snowman starts to lose parts at about 8 s on the
clock; with 3 s left you still get him, the sky and the snow he stands on.

A scene is 46 presses on average (70 at most), with 13 fills and 17 changes, and up to 500 commands to
the game's server. The game sends at most 160 per second (spec 02 §5).

## 8. Making the recipes
Two groups of words:
- **2,548 words that we can draw,** which share 1,857 pictures. One recipe per picture serves all of
  its words.
- **1,138 words that we can't.** Some of them make a scene without a subject; how many is unknown until
  it is tried. (3 more are on the reject list and get none.)

### (a) With an AI model, once, on this computer
1. For each word our script makes one picture of up to six of its drawings, with the closed areas
   numbered.
2. The model gets that picture, the palette, the slots, about 400 usual props and the 25 hand-written
   recipes as examples. It answers with two recipes per word, in a fixed form, naming areas by number.
   For an abstract word it may answer "no scene".
3. Our code turns the numbers into places, and checks: the format, library words only, palette colours
   only. Then it composes the scene. A recipe is **dropped and logged** if anything is wrong, or if a
   fill of its subject would be skipped. Dropped words get one more try, with the reason.
4. The rest is committed as JSON. The model is never called by the API or the extension.
5. **The user's review:** a page like the icons' (spec 08 §8), with each rich picture and a reject button.
   A rejected recipe never comes back, and its word is drawn as today. Suggested: look at all of the
   300 most common words and a random 150 of the others.

### (b) By hand for 300 words, by rules for the rest
Another 275 recipes by hand, like the 25 here. For the rest a table by category: animals get grass
and sky, vehicles a road, food a table.
- **For it:** no key, no cost, nothing sent anywhere.
- **Against it:** the rules can colour an animal's surroundings, but not know which area of a drawing
  is the beak. Most of the 2,248 other words would get a background and one guessed colour. Abstract
  words get nothing.

### Recommendation: (a), beginning with a trial
The 25 showed where the work is: seeing which area of a particular drawing is the wheel and which the
door. A model that sees the picture can do that; a table can't. The strict check makes a bad answer
harmless, and the review sorts out the ugly ones.

**Cost** (prices of 2026-12-24 from
[Anthropic's price page](https://platform.claude.com/docs/en/about-claude/pricing), in batches at half
price, 5 words per request, about 3,000 words):

| Model | Per million tokens, in / out | All words | The trial, 100 words |
|---|---|---|---|
| Claude Opus 5.6 *(recommended)* | $2 / $10 | about $80 ($60–$95) | about $3 |
| Claude Sonnet 5.6 | $1 / $5 | about $40 ($30–$50) | about $1.50 |

- **How it is counted:** per word about 2,400 tokens in (its picture 640, its share of the instructions
  1,600) and 1,300 to 2,200 out (two recipes about 700, the rest thinking), and 15% of the words tried
  twice. The thinking is a guess, and it is the largest part. **The trial measures it** before the full
  run.
- **A limit** is set in the script: it stops at the amount that the user names.
- Claude Opus 5.6 needs the API account to allow 30 days of data retention. Only words and library
  drawings are sent.

**What (a) needs from the user:**
1. An API key from the [Claude Console](https://platform.claude.com/), with about $100 of credit. Some
   Claude plans include API credit every month (the price page says which).
2. The key in the file `scripts/recipes/.env` as `ANTHROPIC_API_KEY=…`. Git ignores that file; the key
   is never committed, printed or put in the extension.
3. The choice of model, and the most it may cost.

**The trial:** 70 drawable words and 30 abstract ones, on a page like §9's. The user decides after it
whether the rest is made the same way, with the cheaper model, or by (b).

## 9. The prototype
`pnpm --filter recipes preview [--words=sun,cat]` writes `scripts/recipes/out/preview.html`
(gitignored). For each word: today's outline next to the rich picture, the time each takes at Fast and
Natural, and the skipped fills. Above them, one scene with less and less time.
- **The recipes:** `scripts/recipes/data/recipes.json`: sun, tree, fish, car, house, apple, cat, boat,
  snowman, Christmas tree, birthday cake, police car, beach, rain, night, volcano, rainbow, pizza,
  flower, bee, rocket, island, campfire, lighthouse, ice cream.
- **Skipped fills in these 25: none.** An area that `rest` finds open isn't counted; one candle flame
  of the cake stays white that way.
- **The pictures are what the game would show.** Our canvas (`game-canvas.ts`) was compared with the
  game's own script, offline in a hidden browser: 40 rounds of random strokes and fills and all 25
  scenes, without one differing pixel (spec 02 §5a).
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
  a recipe is refused; slots; the order, the skipped fills, the ground, which drawing, parts and
  copies; `planSchedule` with numbers and changes.
- **`scripts/recipes`:** the 25 recipes and the parts book pass the check, name only drawings that
  exist, and give scenes without a skipped fill, within the time at both speeds; bad recipes are
  dropped with their reasons; rejected words aren't library words; what the page shows.
- **Later, with §10 and §11:** the fake page learns to fill; a stop at every kind of step leaves brush
  and black; a gap in a line that only the real canvas has skips the fill; OFF does nothing; the live
  checks.

## 13. Later
- Recipes for Combination turns with one shared background.
- Colours for the image that you drop or paste (spec 09).
