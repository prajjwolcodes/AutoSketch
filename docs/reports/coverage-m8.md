# Coverage report: how many skribbl.io words AutoSketch can draw (M8)

*This is v1.1's report. v1.2's is [coverage-m9.md](coverage-m9.md).*

*2026-12-22. Updated the same day after the review of specs 07–08: the sets are Tabler, Lucide and
Phosphor, and the automatic filter (spec 08 §2) is applied. Updated again on 2026-12-23 after the
review by eye (`scripts/icons/review/deny.json`), and recounted the same day (T8.12) with the API's
own `resolveWord` over the committed data, so the numbers are what ships (§ "Method"). Earlier
numbers are kept below as "before the filter" and "after the filter". Rerun with `pnpm --filter icons coverage`; it prints every table
below and writes `scripts/icons/out/coverage.json`.*

## Summary
| | Drawable words | Share of the list | At least 1 of 3 offered is drawable |
|---|---|---|---|
| **Today** (Quick, Draw! + aliases) | 381 | **10.3%** | **27.9%** |
| Icons from Tabler, Lucide and Phosphor, before the filter | 865 | 23.4% | 55.2% |
| Icons, after the automatic filter | 800 | 21.7% | 52.0% |
| **Icons, after the filter and the review by eye (v1.1)** | **763** | **20.7%** | **50.1%** |

- Today, about 1 turn in 4 offers a word AutoSketch can draw. With the reviewed icons it is 1 in 2.
- The filter removed 65 of the 865 words (§ "The automatic filter"), and the review 37 more (§ "The
  review by eye").
- **Combination mode** (both words drawable, spec 07 §6): a random pair 4.3% of the time, today
  1.1%.

## The word list
- **Source:** [MrDiamond64's gist "words.txt"](https://gist.github.com/MrDiamond64/b2081f2cb4ca6d11e848edaeb5ae1814),
  revision `4f46235f819cc4733ae9f0b6030bfd0590268d6e` (updated 2026-10-24). It is made by a tool
  that dumps the game's English list.
  - SHA-256 `37cafbfd13aa174c37847f8d223809ce641720256c5faf48038e993fc1d3b94c`.
  - The scripts download this exact revision and check the hash (`scripts/icons/src/words.ts`).
- **Size:** 3,689 distinct words. 523 have more than one word, and 539 are capitalized (names,
  places, characters).
- **Checked live:** all 17 words skribbl.io offered in the spec 07 probe on 2026-12-22 are on it.
  They were Wales, run, puppet, eye, baseball bat, furnace, morning, Stephen Hawking, alligator,
  meteor, Pegasus, cloud, London Eye, Black Friday, push, detergent and invincible.
- **Not committed:** the gist has no licence, so the repository keeps only the URL, revision and
  hash.
- **Other lists**, not used:
  - [shrugify/skribbl-wordlists](https://awesome.ecosyste.ms/projects/github.com%2Fshrugify%2Fskribbl-wordlists);
  - [skribblio-opening-finder](https://github.com/gallium-gonzollium/skribblio-opening-finder);
  - [an older gist by arjvik](https://gist.github.com/arjvik/f6b350cb97d06920f99f24b364ace340).

## Method
- **Today:** each word through the real `resolveCategory` (spec 04 §3), with the committed
  `index.json` (345 categories) and `aliases.json`.
- **Icons, what ships** *(T8.12, 2026-12-23)*: each word goes through the API's own `resolveWord`
  (spec 08 §2), over the committed `apps/api` data, built by the same `wordDataFrom` the API
  uses. No copy of the matching rules is involved.
  - So the forms come first and the sets second: the word's own name in any set, then the name
    minus `s`, minus `es`, plus `s`. For each key, the build (spec 08 §4) picks the first set,
    in the order Tabler → Lucide → Phosphor, whose icon converts, passes the filter and isn't in
    `scripts/icons/review/deny.json` (§ "The review by eye").
  - The coverage command checks that the committed data agrees with the sets, the filter and
    `deny.json` for every list word ("Matching: …"), and warns if not.
  - "Before the filter" and "after the filter" build the same data in memory, with no filter and
    no deny list, or with the filter only, and match the same way.
- **Icon options** (the review page's cards, and the per-set tables): every icon any set has under
  any form of the word, converted the way the pipeline converts it (spec 08 §3). "Drawable" means
  it passed: every one did.
- **What the first count got wrong** *(found in T8.11)*. Until T8.12 the scripts matched with their
  own code, set by set, stopping at the first form a set has. That missed what the API does for 4
  words:
  - "tool" draws `tabler:tools` (`tabler:tool` is "System"), and "direction" draws
    `tabler:directions` (`tabler:direction` was rejected). The first count had them as not
    drawn.
  - "scales" draws `ph:scales`, not `lucide:scale`; "club" draws `lucide:club`, not
    `tabler:clubs`. An exact name in a later set beats a plural form in an earlier one.
- **"At least 1 of k offered":** 1 − C(n−d, k) / C(n, k), with n = 3,689 and d drawable words. This
  assumes the game offers k distinct words, uniformly at random from the list.
  - Custom words (private rooms) aren't counted.
- **Combination mode:** both words drawable, d(d−1) / (n(n−1)) for a random pair. "With 3 choices
  for each word" squares the 1-of-3 chance.
- **Packages:** `@iconify-json/tabler@1.2.53`, `@iconify-json/lucide@1.2.168`,
  `@iconify-json/ph@1.2.2`. Categories from `@tabler/icons@3.60.0`, Lucide's repository at release
  1.94.0 (commit `4efd784`) and `@phosphor-icons/core@2.1.1` (spec 08 §2).

## Today, by rule
| Rule (spec 04 §3) | Words |
|---|---|
| 1 exact | 283 |
| 2 alias | 30 |
| 3 plural | 5 |
| 4 run together | 7 |
| 5 partial (last word of a phrase) | 56 |
| **Total** | **381 (10.3%)** |

Some rule 5 matches look wrong on their own and are candidates for the deny list (T8.8):
- asteroid belt → belt; Green Lantern → lantern; London Eye → eye;
- Sydney Opera House → house; Death Star → star; tuning fork → fork;
- conveyor belt → belt; cable car → car; Ferris wheel → wheel; water cooler → cooler.

## Icons before the filter, set by set
Words Quick, Draw! doesn't cover, with the sets added in order. Each set's "+" column counts only
words the sets before it don't have.

| Set | List words it has | + new words | Total drawable | Share |
|---|---|---|---|---|
| (today) | | | 381 | 10.3% |
| Tabler | 317 | +317 | 698 | 18.9% |
| Lucide | 249 | +105 | 803 | 21.8% |
| Phosphor | 209 | +62 | **865** | **23.4%** |
| *Compared in the first version, not used:* | | | | |
| Material Symbols | 261 | +117 | 982 | 26.6% |
| Iconoir | 165 | +50 | 1,032 | 28.0% |
| IconPark Outline | 326 | +121 | 1,153 | 31.3% |
| Hugeicons | 439 | +125 | 1,278 | 34.6% |

- **484 list words** get an icon from the three sets (492 with the 8 rule 5 words of "Where rule 5
  and icons disagree").
- **Every matched icon converted** within the limits (1–25 strokes, 2–400 points).
  - Tabler and Lucide icons are drawn with strokes (centerlines).
  - Phosphor icons are filled shapes, traced as outlines.

## The automatic filter (spec 08 §2)
### Categories excluded, per set
An icon is dropped when every category it has is on its set's list. Counts are the list words'
candidate icons each category removed.

| Set | Symbolic categories, with the list candidates each removed |
|---|---|
| Tabler | System 47, Text 11, Zodiac 6, Arrows 5, Development 5, Math 4, Symbols 4, Currencies 2, Laundry 2, Badges 1; and Brand, Charts, Database, Extensions, Letters, Logic, Numbers, Version control, 0 each |
| Lucide | text 15, files 8, development 6, account 3, layout 3, social 3, arrows 2, connectivity 2, math 2, notifications 2, letters-digits 1; and charts, cursors, 0 each |
| Phosphor | system 14, editor 2; and arrows, brands, 0 each |

An icon in several categories counts once under each. Since T8.12 the candidates are every icon a
set has under any form of the word ("tool" and "tools"), so the counts are a little higher than the
first count's.

### Lettering
Icons that show letters or digits, of any script, or a currency sign:
- **By name** (a letter, a number that isn't a variant, a code like `mp3`, a lettering word):
  `lucide:bitcoin`, `lucide:currency`, `ph:text-t`, `ph:translate` among the list's candidates.
- **By eye** (`scripts/icons/data/lettering.json`), after looking at all 650 list candidates the
  other rules leave: `tabler:parking` (P), `tabler:coin` and `lucide:receipt` ($), `lucide:coins`
  (1), `ph:virtual-reality` (VR), `ph:exam` (A+).

### What it removed
| Set | List candidates | Dropped: category | Dropped: lettering | Left |
|---|---|---|---|---|
| Tabler | 336 | 87 | 2 | 247 |
| Lucide | 260 | 34 | 4 | 222 |
| Phosphor | 221 | 14 | 4 | 203 |

- **Icon-drawn list words:** 492 before the filter, **427** after it.
- **33 moved to a later icon**, because the first one was dropped:
  - from Tabler's "System": sparkles, dots, lock, scale, barcode, luggage, telescope, toilet
    paper, library, bell, galaxy, fingerprint, graph, shield, fire extinguisher, share, wallpaper,
    trash, spiral, vault, and tool (to `tabler:tools`, the plural form);
  - from Tabler's "Text": asterisk, signature, scribble, link, code;
  - from Tabler's "Symbols": Mars, Venus, cross, peace;
  - others: award (Badges), bug (Development), coin (lettering).
  - Mars and Venus now get Lucide's gender signs, left to the review.
  - The first count also had scales and log here. As the API matches, they draw `ph:scales` and
    `ph:log` (an exact name) with or without the filter.
- **65 lost their icon:**
  - **Symbols, UI and text, as intended (37):** menu, filter, label, notification, undo, app,
    click, credit, save, list, download, refresh, type, check, dashboard, text, math, switch,
    signal, question, dock, copy, vote, loop, fold, space, point, password, warning, heading,
    language, translate, sheet, braces, block, universe, Steam;
  - **lettering and currency signs (6):** Bitcoin, parking, virtual reality, exam, currency, tax;
  - **the planets' astrology signs (6, Zodiac):** Neptune, Mercury, Uranus, Pluto, Saturn,
    Jupiter;
  - **laundry symbols (2):** wash, bleach;
  - **good pictures lost to a whole category (14):** stopwatch, spray, search, alarm, pray, spy,
    weight, sandbox, outlet, friend (Tabler "System"), canary (a bird, in "Development"),
    abacus and pendulum (Math), Bible (Text). Keeping them would need an allow list (spec 08 §10).
- **Rule 5 conflicts:** all 8 icons that beat rule 5 pass the filter (see below).

## The review by eye (2026-12-23)
Every one of the 426 icon-drawn list words was looked at, with each set's icon drawn as
AutoSketch draws it. Done by Claude at the user's request, on a contact sheet of the converted
drawings; the rejects were saved through the review server's export (spec 08 §8).

**The rule:** reject an icon when a skribbl.io guesser is unlikely to get the word from it: a UI
symbol, a bare shape, the wrong sense of the word, or an emblem. Borderline drawings that a
guesser could plausibly get are kept.

**Rejected icons (47):** 44 by Claude, plus 3 rejected by the user on the review page:
`tabler:robot`, then `tabler:plug` and `lucide:plug` (Phosphor's robot and plug are used instead).
- **UI symbols and bare shapes:** `tabler:background`, `tabler:braille` (dots), `tabler:capsule`
  (an oval), `tabler:capture`, `tabler:cast` and `lucide:cast` (screen casting),
  `tabler:cell` (hexagons), `tabler:contrast` and `lucide:contrast`, `tabler:direction`
  (chevrons), `lucide:dot` (a big circle for "dots"), `ph:empty` (∅), `tabler:frame` and
  `lucide:frame` (crop marks), `tabler:grain` (dots), `ph:graph` (nodes), `tabler:layout-grid-add`,
  `lucide:group`, `ph:intersection` (∩), `tabler:lane` (two lines), `lucide:laser` (a burst),
  `lucide:lens` (a circle), `lucide:library` (lines), `tabler:mask` (a square with a circle),
  `tabler:mist` (dashes), `tabler:network`, `ph:path`, `ph:queue`, `lucide:rows-2` and `ph:rows`,
  `tabler:section`, `tabler:shadow`, `ph:stop` (a square, not a stop sign), `tabler:vector`;
- **wrong sense:** `tabler:bubble` (a thought bubble), `tabler:cardboards` (VR goggles),
  `lucide:hop` (the plant), `ph:seal` (a badge, not the animal), `ph:paper-plane` (reads as a
  pointer arrow), `tabler:dna` and `lucide:dna` (odd shapes; Phosphor's is good);
- **signs:** `lucide:mars` and `lucide:venus` (♂ and ♀ for the planets);
- **emblem:** `tabler:olympics` (the rings are a protected emblem).

**Rejected words (3),** whose icon is right for another word: "new" (a newspaper, from `news`),
"ring" (gymnastic rings, from `rings`), "sunshine" (Tabler's `sunset`, by an Iconify alias).

**Effect:**
- 6 words moved to another set's icon: bubble → `lucide:bubbles`, grid → `lucide:grid-3x3`, DNA →
  `ph:dna`, grain → `ph:grains`, robot → `ph:robot`, plug → `ph:plug`.
- 38 words lost their icon: background, braille, capsule, capture, cardboard, cast, cell,
  contrast, direction, dots, empty, frame, graph, group, hop, intersection, lane, laser, lens,
  library, Mars, mask, mist, network, new, Olympics, paper plane, path, queue, ring, row, seal,
  section, shadow, stop, sunshine, vector, Venus.
- Icons draw **388** list words. None of the 8 that beat rule 5 was rejected.
- **Recounted as the API matches** *(T8.12)*: 7 words moved (the 6 above, and direction →
  `tabler:directions`), 37 lost their icon (direction is drawn), and icons draw **390** list
  words, tool included.
- **Kept as borderline:** repeat, share, broadcast, power, code (`</>`), asterisk, blueprint (with
  a `#`), memory (a RAM stick), tablet, wallpaper, dessert, hole, tray, club and spade (the card
  suits), blind (a person with a cane), Windows (a window), Lego (a minifigure head).
- The sample's estimate (about 715 words) was low: the review rejected 9% of the icon words, not
  the sample's 20%.

## The chance of a drawable word
At least one of the k offered words is drawable:

| Words offered (k) | Today | Before the filter | After the filter | **After the review** |
|---|---|---|---|---|
| 1 | 10.3% | 23.4% | 21.7% | **20.7%** |
| 2 | 19.6% | 41.4% | 38.7% | **37.1%** |
| **3 (default)** | **27.9%** | 55.2% | 52.0% | **50.1%** |
| 4 | 35.4% | 65.7% | 62.4% | **60.4%** |
| 5 | 42.0% | 73.7% | 70.6% | **68.6%** |

**Combination mode** (spec 07 §6), both words drawable:

| | Today | After the filter | **After the review** |
|---|---|---|---|
| A random pair | 1.1% | 4.7% | **4.3%** |
| A drawable pair is on offer (3 choices for each word) | 7.8% | 27.0% | 25.1% |

The second row is reachable only if the drawer knows which words are drawable. The highlight
skips Combination mode, so the drawer picks without that help.

## Quality: the preview sample
`pnpm --filter icons preview --count=30 --seed=8` drew 30 random list words that only icons cover,
before the filter and with Material Symbols. Each was judged by eye, comparing the drawing with the
word:

| Judgement | Words |
|---|---|
| **Good (15)** | mop, spade, playing card, pendulum, boots, fire extinguisher, coin, cupcake, lock, rug, beans, shower, Earth, dress, spiral |
| **Borderline (5)** | repeat, shrub, boy, hiking, flight |
| **Bad (10)** | virtual reality (the letters "VR"), blanket, lane, background, fluid, chips, lyrics, north, network, empty |

- **The tracing itself was faithful in every case.** The bad ones are icons that stand for the word
  as a symbol, not pictures of it. The fill-traced (double-line) drawings mostly stay readable.
- **Material Symbols only:** 8 words, 0 good (5 bad, 3 borderline). This is why the set isn't used.
- **The 22 words the three sets draw:** 15 good, 2 borderline (repeat, shrub), 5 bad (virtual
  reality, lane, background, network, empty).
- **After the filter:**
  - virtual reality is dropped (lettering), and pendulum, a good one, is lost (Tabler "Math");
  - fire extinguisher, coin, lock and spiral move to another set's icon, still good;
  - lane, background, network and empty are still there: the review has to reject them.
- **Estimate after the review:** 4 of the 20 sample words left are bad. If the review rejects
  icons in that proportion, about 85 of the 426 go: about 715 drawable words (19.4%), 47.6% for 3
  offered. The sample is small, so this is rough; fallbacks to a later set would save some.

## Where rule 5 and icons disagree
For 10 list words, rule 5 (partial) matches today and an icon names the whole word. By eye, the
icon is the better drawing in 9 of 10. So spec 08 §2 tries icons before rule 5 (approved).

| Word | Rule 5 today | Icon used after the filter |
|---|---|---|
| Christmas tree | tree | `tabler:christmas-tree` |
| shooting star | star | `ph:shooting-star` |
| rocking chair | chair | `tabler:rocking-chair` |
| cable car | car | `lucide:cable-car` |
| hard hat | hat | `lucide:hard-hat` |
| steering wheel | wheel | `tabler:steering-wheel` |
| Ferris wheel | wheel | `lucide:ferris-wheel` |
| swimming pool | pool (a tie) | `ph:swimming-pool` |
| electric car | car | (Material Symbols only: rule 5 stays) |
| conveyor belt | belt | (Material Symbols only: rule 5 stays) |

So the 800 after the filter are 325 words from rules 1–4, 427 from icons (these 8 included) and
48 from rule 5. After the review, the 763 are 325, 390 and 48 (761 = 325, 388 and 48 before the
T8.12 recount).

## Names that need a decision
These came from reviewing the capitalized list words icons match, plus the conflicts above. All
are now decided:
- **Planets drawn as astrology signs:** Neptune, Mercury, Uranus, Pluto, Saturn and Jupiter are
  dropped by the filter (Tabler "Zodiac"). Mars and Venus fell back to Lucide's gender signs, which
  the review rejected.
- **Steam** (`tabler:steam`, not steam): dropped by the filter (System).
- **Lettering:** `ph:virtual-reality`, `lucide:coins` and Bitcoin (₿) are dropped by the filter.
- **Olympics:** rejected in the review (a protected emblem).
- **DNA:** Phosphor's, after the review rejected Tabler's and Lucide's.
- **Kept:** Windows (draws a window, not the logo), Lego (a minifigure head, not the logo),
  Segway, USB, SIM card, Hula Hoop, CPU, Earth.
- **Gone with Material Symbols:** South America, Coronavirus, `material-symbols:android`,
  `material-symbols:lan`.

## Index size (spec 08 §4)
| | Before the filter (3 sets) | After the filter | **After the review** |
|---|---|---|---|
| Keys served | 7,974 | 4,837 | **4,795** |
| Icons that failed conversion | 1 (`tabler:file-isr`, `<defs>`) | 1 | 1 |
| Data, one drawing per key | 2.5 MB in 29 bucket files (largest 391 KB) | about 1.5 MB in 25 files (largest `c`, 210 KB) | **1.56 MB in 25 files (largest `c`, 208 KB), as built** |
| Key list in `index.json` | 122 KB | 72 KB | **72 KB (the file: 72 KB)** |

**Over every clean name** (not only list words), after the review:

| Set | Clean names | Not drawable | Dropped: category | Dropped: lettering | Rejected in the review | Left |
|---|---|---|---|---|---|---|
| Tabler | 5,423 | 1 | 2,372 | 257 | 27 | 2,766 |
| Lucide | 2,441 | 0 | 529 | 157 | 15 | 1,740 |
| Phosphor | 1,440 | 0 | 261 | 122 | 10 | 1,047 |

- 7,975 distinct clean names; 4,795 keys are served after the review (4,837 after the filter).
- **As built by `build-data` (T8.8, 2026-12-23):** the same 4,795 keys. Each key's icon is the
  first set's that is left: Tabler serves 2,766, Lucide 1,379 (361 more are behind Tabler's),
  Phosphor 650 (397 behind). `dataHash` `cec42a642f03bd35`.
- "Rejected in the review" counts the clean names whose icon was rejected, Iconify aliases of it
  included, plus a clean name that is itself a rejected word (Tabler's `sunshine`). "new" and "ring"
  remove no key: they reach `news` and `rings` only by the plural rule, and those stay served for
  their own words. So the icon index also lists the rejected words (spec 08 §4).
- The name rule for lettering drops 536 icons, mostly names with modifiers no word matches anyway
  (`basket-x`, `camera-dollar`, `message-2-ai`).
- Before the filter, over every clean name of the three sets and Material Symbols: points median
  34, 90th percentile 70, max 224; strokes median 4, 90th percentile 7, max 24.

## Not measured
- How often the game offers each word. The probability tables assume every word is equally likely.
- Whether people guess icon drawings as often as Quick, Draw! ones. That is the live test's job
  (T8.11), in the PRD's success metrics' terms.
