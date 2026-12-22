# Coverage report: how many skribbl.io words AutoSketch can draw (M8)

*2026-12-22. Rerun with `pnpm --filter icons coverage`; it prints every table below and writes
`scripts/icons/out/coverage.json`.*

## Summary
| | Drawable words | Share of the list | At least 1 of 3 offered is drawable |
|---|---|---|---|
| **Today** (Quick, Draw! + aliases) | 381 | **10.3%** | **27.9%** |
| **With icons:** Tabler, Lucide, Phosphor (proposed, spec 08) | 865 | **23.4%** | **55.2%** |
| With icons, plus Material Symbols | 982 | 26.6% | 60.5% |
| Proposed, after removing bad icon matches (estimate, see "Quality") | ≈ 710–755 | ≈ 19–20% | ≈ 47–50% |

Today, about 1 turn in 4 offers a word AutoSketch can draw. With icons it would be about 1 in 2.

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
  - Each word the resolver misses is matched against each set's clean names (spec 08 §2): the exact
    name or a plural form, no modifier names.
  - Each matched icon is converted the way the pipeline will convert it (spec 08 §3). "Drawable"
    means it passed: every matched icon did.
  - Sets are added in priority order, so each set's "+" column counts only words the sets before
    it don't have.
- **"At least 1 of k offered":** 1 − C(n−d, k) / C(n, k), with n = 3,689 and d drawable words. This
  assumes the game offers k distinct words, uniformly at random from the list.
  - Custom words (private rooms) aren't counted.
- **Package versions:** `@iconify-json/tabler@1.2.53`, `lucide@1.2.168`, `ph@1.2.2`,
  `material-symbols@1.2.103`.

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

## Icons, set by set
Words Quick, Draw! doesn't cover, with the sets added in order:

| Set | List words it has | + new words | Total drawable | Share |
|---|---|---|---|---|
| (today) | | | 381 | 10.3% |
| Tabler | 317 | +317 | 698 | 18.9% |
| Lucide | 249 | +105 | 803 | 21.8% |
| Phosphor | 209 | +62 | **865** | **23.4%** |
| Material Symbols | 261 | +117 | 982 | 26.6% |
| *For comparison, after the four:* | | | | |
| Iconoir | 165 | +50 | 1,032 | 28.0% |
| IconPark Outline | 326 | +121 | 1,153 | 31.3% |
| Hugeicons | 439 | +125 | 1,278 | 34.6% |

- **601 list words** get an icon from the four sets, 484 from the three proposed ones.
- **How many of the four sets have each word:** 1 set: 338 words; 2 sets: 133; 3 sets: 88; all
  four: 42.
- **Words only one set has:** 117 only in Material Symbols, 49 only in Phosphor.
- **Every matched icon converted** within the limits (1–25 strokes, 2–400 points).
  - Tabler and Lucide icons are drawn with strokes (centerlines).
  - Phosphor and Material Symbols icons are filled shapes, traced as outlines.

## The chance of a drawable word
At least one of the k offered words is drawable:

| Words offered (k) | Today | Proposed (3 sets) | With Material Symbols |
|---|---|---|---|
| 1 | 10.3% | 23.4% | 26.6% |
| 2 | 19.6% | 41.4% | 46.2% |
| **3 (default)** | **27.9%** | **55.2%** | **60.5%** |
| 4 | 35.4% | 65.7% | 71.0% |
| 5 | 42.0% | 73.7% | 78.7% |

Other ways to count, for 3 offered words:

| Scenario | Drawable | Share | At least 1 of 3 |
|---|---|---|---|
| Icons from Tabler and Lucide only | 803 | 21.8% | 52.1% |
| Only icon words that 2+ of the four sets agree on | 644 | 17.5% | 43.8% |

## Quality: the preview sample
`pnpm --filter icons preview` (seed 8) drew 30 random list words that only icons cover, from the
601. Each was judged by eye, comparing the drawing with the word:

| Judgement | Words |
|---|---|
| **Good (15)** | mop, spade, playing card, pendulum, boots, fire extinguisher, coin, cupcake, lock, rug, beans, shower, Earth, dress, spiral |
| **Borderline (5)** | repeat, shrub, boy, hiking, flight |
| **Bad (10)** | virtual reality (the letters "VR"), blanket, lane, background, fluid, chips, lyrics, north, network, empty |

- **The tracing itself was faithful in every case.** The bad ones are icons that stand for the word
  as a symbol, not pictures of it. The fill-traced (double-line) drawings mostly stay readable.
- **By set:**
  - Material Symbols only: 8 words, 0 good (5 bad, 3 borderline). This is why spec 08 leaves the set
    out.
  - Of the 22 words a proposed set draws: 15 good, 2 borderline, 5 bad.
- **By agreement:** words 2+ sets have were good 8 times in 10; words one set has, 7 in 20.
- **Estimate after the review:**
  - If the review removes bad matches in the sample's proportion, keeping good and borderline
    (17 of 22) gives about 755 words (20.5%, 49.7% for 3 offered).
  - Keeping only good ones (15 of 22) gives about 711 (19.3%, 47.4%).
  - The sample is small, so these are rough.

## Where rule 5 and icons disagree
For 10 list words, rule 5 (partial) matches today and an icon names the whole word. By eye, the
icon is the better drawing in 9 of 10. So spec 08 §2 tries icons before rule 5.

| Word | Rule 5 today | Icon (sets) |
|---|---|---|
| Christmas tree | tree | tabler |
| shooting star | star | ph |
| electric car | car | material-symbols only |
| conveyor belt | belt | material-symbols only |
| rocking chair | chair | tabler, lucide |
| cable car | car | lucide, ph, material-symbols |
| hard hat | hat | lucide, ph |
| steering wheel | wheel | tabler, lucide, ph |
| Ferris wheel | wheel | lucide |
| swimming pool | pool (a tie) | ph |

With the three proposed sets, 8 of the 10 move to icons.

## Names that need a decision
These came from reviewing the 25 capitalized list words icons match, plus the conflicts above.
- **Deny: astrology or gender signs.**
  - Tabler and Lucide draw the planets as these signs: Mars, Venus, Mercury, Neptune, Uranus,
    Pluto, Saturn and Jupiter. Jupiter reads as "24".
- **Deny: wrong sense.**
  - `tabler:steam` (not steam);
  - `material-symbols:lan`.
- **Deny: brands and emblems.**
  - `material-symbols:android`, a brand;
  - `tabler:olympics`, a protected emblem.
- **Deny: lettering.**
  - `ph:virtual-reality` draws "VR";
  - `lucide:coins` has a "1".
- **Keep, but flag:**
  - Lego (a brick, not the logo);
  - Bitcoin (the ₿ sign).
- **Fine:** South America, USB, SIM card, Hula Hoop, Bible, CPU, Coronavirus.
- **Mixed:**
  - DNA: Phosphor's is good, Tabler's and Lucide's are odd;
  - Windows draws a window;
  - Segway.

## Index size (spec 08 §4)
| | Proposed (3 sets) | With Material Symbols |
|---|---|---|
| Clean names served | 7,974 | 11,491 |
| Icons that failed conversion | 1 (`tabler:file-isr`, `<defs>`) | 2 (+ `material-symbols:face-5`, 34 strokes) |
| Data, one drawing per word | 2.5 MB in 29 bucket files (largest 391 KB) | 4.2 MB in 35 files |
| Key list in `index.json` | 122 KB | 177 KB |

**Over every clean name of the four sets:**
- points: median 34, 90th percentile 70, max 224;
- strokes: median 4, 90th percentile 7, max 24.

## Not measured
- How often the game offers each word. The probability tables assume every word is equally likely.
- Whether people guess icon drawings as often as Quick, Draw! ones. That is the live test's job
  (T8.11), in the PRD's success metrics' terms.
