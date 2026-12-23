# Coverage report: how many skribbl.io words AutoSketch can draw (M9, v1.2)

*2026-12-23, for 0.3.0. The numbers are what the data in this checkout serves: `dataHash`
`a9065eaceb6ee661`. Rerun with `pnpm --filter icons coverage`; it prints every number below except the
drawing times and the server measurements. v1.1's report is [coverage-m8.md](coverage-m8.md).*

## Summary
| | Drawable words | Share of the list | At least 1 of 3 offered is drawable |
|---|---|---|---|
| v1.0 (Quick, Draw! + 57 aliases) | 381 | 10.3% | 27.9% |
| v1.1 (3 icon sets), the last release | 763 | 20.7% | 50.1% |
| **v1.2 (more aliases, 6 icon sets)** | **2,548** | **69.1%** | **97.0%** |

- With 3 words to choose from, nearly every turn (97 in 100) offers a word AutoSketch can draw. In
  v1.1 it was 1 turn in 2.
- **Since v1.1:** 1,785 words more, 739 as before, 24 that start with a closer picture (below), none
  lost.
- **Combination mode** (both words drawable, spec 07 §6): 47.7% of random pairs, against 4.3%.

**What "drawable" means here.** AutoSketch has a picture for the word that a typical player, asked to
draw it, would draw roughly like that. That was judged by eye, by Claude. It doesn't say how fast
people guess it: for 1,036 words the picture is one of a synonym or a near thing ("garbage" → a trash
can), and some of those are harder than a picture of the word itself.

**The user's sample review** (spec 08 §8): 150 of the 1,785 new words, picked at random (seed 1), and
the 18 words that are back with another picture. Both were exported with no rejects.

| Source | In the sample | Rejected |
|---|---|---|
| Game Icons | 49 | 0 |
| Fluent Emoji High Contrast | 41 | 0 |
| Quick, Draw! | 22 | 0 |
| Lucide | 12 | 0 |
| Material Design Icons | 11 | 0 |
| Tabler | 9 | 0 |
| Phosphor | 6 | 0 |
| **All** | **150** | **0 (0.0%)** |

## What draws the words
| Drawn by (spec 08 §2) | v1.1 | v1.2 |
|---|---|---|
| Quick, Draw!, the word's own name | 283 | 283 |
| Quick, Draw!, plural or run together | 12 | 12 |
| Quick, Draw!, an alias | 30 | 239 |
| An icon, by name | 390 | 951 |
| An icon alias | | 1,036 |
| Quick, Draw! rule 5 (last word of a phrase) | 48 | 27 |
| **All** | **763** | **2,548** |

- **The first picture of the 1,987 icon words** comes from Game Icons for 662, Fluent 489, Tabler
  369, Lucide 198, MDI 145, Phosphor 124.
- **29 words beat rule 5,** which drew only their last word: Christmas tree, sand castle, steering
  wheel, haunted house. 27 words still go to it, some of them wrongly on their own (Tom Cat → cat is
  fine, tuning fork → fork isn't).

## Where the 1,785 new words come from
By the first picture of each. The licences are quoted from the sets' own metadata, with the SPDX id.

| Set | New words | Of these, borrowed by alias | Of these, nothing else draws | Licence |
|---|---|---|---|---|
| Game Icons | 651 | 384 | 651 | "CC BY 3.0" (CC-BY-3.0) |
| Fluent Emoji High Contrast | 483 | 350 | 368 | "MIT" (MIT) |
| Tabler | 161 | 142 | 51 | "MIT" (MIT) |
| Material Design Icons | 141 | 16 | 118 | "Apache 2.0" (Apache-2.0) |
| Lucide | 82 | 80 | 29 | "ISC" (ISC) |
| Phosphor | 58 | 56 | 31 | "MIT" (MIT) |
| **All sets** | **1,576** | **1,028** | | |

- **No set has another licence** than MIT, ISC, Apache-2.0 or CC BY; the report flags one that does.
- **The other 209** come from Quick, Draw! (CC BY 4.0) through new aliases.
- **"Nothing else draws"** is what dropping the set would cost. Game Icons is last in line, so all of
  its words are ones no other set has.

## Set by set, before the filter
Words Quick, Draw! doesn't cover, with the sets added in order. "+" counts only words the sets
before it don't have; aliases to icons are included.

| Set | List words it has | + new words | Total drawable | Share |
|---|---|---|---|---|
| (Quick, Draw! alone, with the new aliases) | | | 590 | 16.0% |
| Tabler | 477 | +477 | 1,067 | 28.9% |
| Lucide | 397 | +169 | 1,236 | 33.5% |
| Phosphor | 362 | +103 | 1,339 | 36.3% |
| Fluent Emoji High Contrast | 719 | +482 | 1,821 | 49.4% |
| Material Design Icons (allowed names) | 186 | +137 | 1,958 | 53.1% |
| Game Icons | 1,066 | +634 | **2,592** | **70.3%** |

## The filter and the first review (spec 08 §2, §8)
| Set | List candidates | Dropped: category | Dropped: lettering | Left |
|---|---|---|---|---|
| Tabler | 396 | 73 | 3 | 320 |
| Lucide | 306 | 31 | 5 | 270 |
| Phosphor | 271 | 15 | 5 | 251 |
| Fluent Emoji High Contrast | 478 | 9 | 3 | 466 |
| Material Design Icons | 155 | 0 | 0 | 155 |
| Game Icons | 857 | 0 | 5 | 852 |

- **Icon words:** 2,031 before the filter, 2,013 after it, **1,987** after `review/deny.json`. 144
  words moved to a later icon.
- **The 18 the filter took:** language, Bitcoin, heading, parking, ace, menu, sheet, app, Mercury,
  bleach, braces, Uranus, text, copy, Pluto, fold, exam, translate.
- **Rejected by eye** (`review/deny.json`): the 47 icons of v1.1's review stay rejected, and 55 more
  are, all but `lucide:road` and `tabler:rings` from the new sets. They don't read as the word
  (`game-icons:claw`, `fluent-emoji-high-contrast:dizzy`) or are the wrong sense of it
  (`game-icons:hops`, the plant, for "hop").
- **Left out as unsuitable** for a game with strangers, whatever the word: `game-icons:suicide`,
  `game-icons:slavery-whip` and `game-icons:balkenkreuz` (a wartime military emblem).
- **Rejected words:** "new", "ring" and "sunshine", from v1.1's review. Nothing draws them or their
  plurals any more, whatever set or alias could (spec 04 §3). *(A first version of this report had
  "ring" and "sunshine" back, with pictures from the new sets. That was a mistake: only the user
  takes a word off the list.)*
- **18 words are back whose picture v1.1's review rejected, but not the word.** They have another
  picture now: braille, capsule, cardboard, dots, frame, graph, group, hop, library, mask, mist,
  network, Olympics, paper plane, path, row, seal, stop. 16 more still have none (background, cell,
  Mars, shadow…).

## Another first picture than in v1.1: 24 words
| Words | v1.1 drew | v1.2 draws |
|---|---|---|
| polar bear, pine tree, top hat, black belt, seat belt, bunk bed, sand castle, full moon, tow truck, dump truck, Death Star, Tower Bridge, Sydney Opera House | the last word of the phrase (a bear, a tree, a hat…) | the thing itself |
| guinea pig, haunted house, electric guitar, conveyor belt, water cooler, asteroid belt, White House, London Eye | the last word (a pig, a house, a guitar, a belt, an eye…) | by alias: a hamster, a spooky house, an electric guitar, a suitcase on a belt, a big water bottle, an asteroid, a building with columns, a Ferris wheel |
| beans, boots, grain | the singular's or plural's icon | an icon of that very name |

## "Draw another" (spec 01, spec 03 §7)
- **561 words** have a Quick, Draw! category's 30 drawings: another one at random each press.
- **547 icon words** have 2 to 6 different pictures, 756 further ones in all.
- **1,440 icon words have only one.** The button says so and leaves the canvas alone. An alias that
  names several icons would help here (spec 08 §10).

## The chance of a drawable word
At least one of the k offered words is drawable (method: [coverage-m8.md](coverage-m8.md), "Method"):

| Words offered (k) | v1.0 | v1.1 | **v1.2** |
|---|---|---|---|
| 1 | 10.3% | 20.7% | **69.1%** |
| 2 | 19.6% | 37.1% | **90.4%** |
| **3 (default)** | 27.9% | 50.1% | **97.0%** |
| 4 | 35.4% | 60.4% | **99.1%** |
| 5 | 42.0% | 68.6% | **99.7%** |

| Combination mode | v1.0 | v1.1 | **v1.2** |
|---|---|---|---|
| A random pair is drawable | 1.1% | 4.3% | **47.7%** |
| A drawable pair is on offer (3 choices for each word) | 7.8% | 25.1% | **94.2%** |

## How long the drawings take
The extension's own fitting and schedule (spec 03 §5), 800×600 canvas, plenty of time left:

| | Fast: median | 95% under | longest | Natural: median | 95% under | longest |
|---|---|---|---|---|---|---|
| Quick, Draw! | 1.0 s | 1.5 s | 2.5 s | 2.1 s | 3.7 s | 6.7 s |
| Icon words, first picture | 1.5 s | 3.1 s | 6.3 s | 3.1 s | 7.9 s | 18.8 s |
| …from v1.1's three sets | 1.0 s | 1.6 s | 2.2 s | 2.1 s | 3.8 s | 5.3 s |
| …from the new sets | 1.8 s | 3.2 s | 6.3 s | 4.0 s | 8.5 s | 18.7 s |

- The new sets have more detail: a median of 67 points for the list's icon words, up to 385.
- **No stroke is left out** with 40 s or more left. On Natural with 20 s left, 8 words lose some; on
  Fast, none do.

## The data
| | v1.1 | v1.2 |
|---|---|---|
| Clean names, all sets | 7,975 | 12,995 |
| Keys served | 4,795 | 9,296 |
| Pictures (a key can have several) | 4,795 | 10,827 |
| Bucket files | 25, 1.56 MB, largest 208 KB | 26, 5.97 MB, largest 735 KB |
| `index.json` | 72 KB | 136 KB |

| Set | Clean names | Not drawable | Dropped: category | Dropped: lettering | Rejected | Left | First for |
|---|---|---|---|---|---|---|---|
| Tabler | 5,423 | 1 | 2,352 | 393 | 27 | 2,650 | 2,650 |
| Lucide | 2,441 | 0 | 527 | 181 | 16 | 1,717 | 1,363 |
| Phosphor | 1,440 | 0 | 259 | 146 | 10 | 1,025 | 635 |
| Fluent Emoji High Contrast | 1,595 | 10 | 230 | 27 | 7 | 1,321 | 1,069 |
| Material Design Icons | 166 | 0 | 0 | 0 | 0 | 166 | 131 |
| Game Icons | 4,136 | 1 | 0 | 141 | 46 | 3,948 | 3,448 |

- **Tabler serves fewer keys than in v1.1** (2,650, not 2,766). This time every icon was looked at for
  letters and digits, not only the list words' candidates, so 136 more of Tabler's names are dropped
  for them. The allow list brings 20 back.
- **On the server** (a local production build): the first request for a letter takes under 30 ms,
  reading its bucket included. An icon word's answer is 1 to 5 KB; a Quick, Draw! word's is about
  11 KB.

## Words with no drawing: 1,141
- **297 are capitalized:** people, brands, places and characters. The icon sets have few of them, on
  purpose (logos are left out).
- **The rest** are mostly actions, qualities and ideas (popular, gentle, itch), and things with no
  good picture in any set (hovercraft, nutcracker, pogo stick).
- The popup's "Missed words" list (spec 07 §7) shows which of them come up in real games.

## Not measured
- How often the game offers each word. The chances above assume every word is equally likely.
- Whether people guess these pictures as often as Quick, Draw!'s. The live check (T9.7) tries a few.
