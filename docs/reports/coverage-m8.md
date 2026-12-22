# Coverage report: how many skribbl.io words AutoSketch can draw (M8)

*2026-12-22. Updated the same day after the review of specs 07–08: the sets are Tabler, Lucide and
Phosphor, and the automatic filter (spec 08 §2) is applied. The first version's numbers were before
the filter, and are kept below as "before the filter". Rerun with `pnpm --filter icons coverage`;
it prints every table below and writes `scripts/icons/out/coverage.json`.*

## Summary
| | Drawable words | Share of the list | At least 1 of 3 offered is drawable |
|---|---|---|---|
| **Today** (Quick, Draw! + aliases) | 381 | **10.3%** | **27.9%** |
| Icons from Tabler, Lucide and Phosphor, before the filter | 865 | 23.4% | 55.2% |
| **Icons, after the automatic filter** | **799** | **21.7%** | **51.9%** |
| After the review by eye (rough estimate, see "Quality") | ≈ 715 | ≈ 19.4% | ≈ 47.6% |

- Today, about 1 turn in 4 offers a word AutoSketch can draw. With the filtered icons it is about
  1 in 2.
- The filter removes 66 of the 865 (§ "The automatic filter"). The review by eye (T8.8) will
  remove more; the 799 is the ceiling until then.
- **Combination mode** (both words drawable, spec 07 §6): a random pair 4.7% of the time, today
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
- **Icons:**
  - Each word that rules 1–4 miss, or that only rule 5 (partial) matches, is matched against each
    set's clean names (spec 08 §2): the exact name or a plural form, no modifier names.
  - Each matched icon is converted the way the pipeline will convert it (spec 08 §3). "Drawable"
    means it passed: every matched icon did.
  - The word gets the icon of the first set, in the order Tabler → Lucide → Phosphor, whose icon
    passes the filter and isn't in `scripts/icons/review/deny.json` (empty today).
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
| Tabler | System 44, Text 11, Zodiac 6, Arrows 5, Development 4, Math 4, Symbols 4, Currencies 2, Laundry 2, Badges 1; and Brand, Charts, Database, Extensions, Letters, Logic, Numbers, Version control, 0 each |
| Lucide | text 15, development 6, files 6, account 3, layout 3, social 3, arrows 2, connectivity 2, math 2, notifications 2, letters-digits 1; and charts, cursors, 0 each |
| Phosphor | system 13, editor 2; and arrows, brands, 0 each |

An icon in several categories counts once under each.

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
| Tabler | 317 | 83 | 2 | 232 |
| Lucide | 252 | 32 | 4 | 216 |
| Phosphor | 213 | 13 | 4 | 196 |

- **Icon-drawn list words:** 492 before the filter, **426** after it.
- **34 moved to a later set's icon**, because the first set's was dropped:
  - from Tabler's "System": sparkles, dots, lock, scale, scales, barcode, luggage, telescope,
    toilet paper, library, bell, galaxy, fingerprint, graph, shield, fire extinguisher, share,
    wallpaper, trash, spiral, vault;
  - from Tabler's "Text": asterisk, signature, scribble, link, code;
  - from Tabler's "Symbols": Mars, Venus, cross, peace;
  - others: award (Badges), log and bug (Development), coin (lettering).
  - Mars and Venus now get Lucide's gender signs, left to the review.
- **66 lost their icon:**
  - **Symbols, UI and text, as intended (37):** menu, filter, label, notification, undo, app,
    click, credit, save, list, download, refresh, type, check, dashboard, text, math, switch,
    signal, question, dock, copy, vote, loop, fold, space, point, password, warning, heading,
    language, translate, sheet, braces, block, universe, Steam;
  - **lettering and currency signs (6):** Bitcoin, parking, virtual reality, exam, currency, tax;
  - **the planets' astrology signs (6, Zodiac):** Neptune, Mercury, Uranus, Pluto, Saturn,
    Jupiter;
  - **laundry symbols (2):** wash, bleach;
  - **good pictures lost to a whole category (15):** stopwatch, spray, search, alarm, pray, spy,
    tool, weight, sandbox, outlet, friend (Tabler "System"), canary (a bird, in "Development"),
    abacus and pendulum (Math), Bible (Text). Keeping them would need an allow list (spec 08 §10).
- **Rule 5 conflicts:** all 8 icons that beat rule 5 pass the filter (see below).

## The chance of a drawable word
At least one of the k offered words is drawable:

| Words offered (k) | Today | Before the filter | **After the filter** |
|---|---|---|---|
| 1 | 10.3% | 23.4% | **21.7%** |
| 2 | 19.6% | 41.4% | **38.6%** |
| **3 (default)** | **27.9%** | 55.2% | **51.9%** |
| 4 | 35.4% | 65.7% | **62.4%** |
| 5 | 42.0% | 73.7% | **70.5%** |

**Combination mode** (spec 07 §6), both words drawable:

| | Today | After the filter |
|---|---|---|
| A random pair | 1.1% | **4.7%** |
| A drawable pair is on offer (3 choices for each word) | 7.8% | 27.0% |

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

So the 799 are 325 words from rules 1–4, 426 from icons (these 8 included) and 48 from rule 5.

## Names that need a decision
These came from reviewing the capitalized list words icons match, plus the conflicts above. Where
they stand after the filter:
- **Planets drawn as astrology signs:** Neptune, Mercury, Uranus, Pluto, Saturn and Jupiter are
  dropped (Tabler "Zodiac"). Mars and Venus fall back to Lucide's gender signs: **the review should
  reject** `lucide:mars` and `lucide:venus`.
- **Steam** (`tabler:steam`, not steam): dropped (System).
- **Lettering:** `ph:virtual-reality`, `lucide:coins` and Bitcoin (₿) are dropped.
- **Still for the review:** Olympics (`tabler:olympics`, a protected emblem); Windows (draws a
  window); Lego (a brick, not the logo); DNA (Phosphor's is good, Tabler's, which is used, is odd);
  Segway.
- **Fine:** USB, SIM card, Hula Hoop, CPU, Earth.
- **Gone with Material Symbols:** South America, Coronavirus, `material-symbols:android`,
  `material-symbols:lan`.

## Index size (spec 08 §4)
| | Before the filter (3 sets) | **After the filter** |
|---|---|---|
| Keys served | 7,974 | **4,837** |
| Icons that failed conversion | 1 (`tabler:file-isr`, `<defs>`) | 1 |
| Data, one drawing per key | 2.5 MB in 29 bucket files (largest 391 KB) | **about 1.5 MB in 25 files (largest `c`, 210 KB)** |
| Key list in `index.json` | 122 KB | **72 KB** |

**Over every clean name** (not only list words):

| Set | Clean names | Not drawable | Dropped: category | Dropped: lettering | Left |
|---|---|---|---|---|---|
| Tabler | 5,423 | 1 | 2,372 | 257 | 2,793 |
| Lucide | 2,441 | 0 | 529 | 157 | 1,755 |
| Phosphor | 1,440 | 0 | 261 | 122 | 1,057 |

- 7,975 distinct clean names; 4,837 keys are served (Tabler 2,793, Lucide 1,388, Phosphor 656).
- The name rule for lettering drops 536 icons, mostly names with modifiers no word matches anyway
  (`basket-x`, `camera-dollar`, `message-2-ai`).
- Before the filter, over every clean name of the three sets and Material Symbols: points median
  34, 90th percentile 70, max 224; strokes median 4, 90th percentile 7, max 24.

## Not measured
- How often the game offers each word. The probability tables assume every word is equally likely.
- Whether people guess icon drawings as often as Quick, Draw! ones. That is the live test's job
  (T8.11), in the PRD's success metrics' terms.
