# Spec 08 — Icon source: line drawings from open icon sets

*Status: decisions approved 2026-12-22 (M8, v1.1); the review by eye was done on 2026-12-23
(`scripts/icons/review/deny.json`, §8). The pipeline's spike (T8.1) is in `scripts/icons/`, with
the automatic filter and the review tool. `build-data` (T8.8, 2026-12-23) writes the served data,
`apps/api/public/data/icons/`. The API serves it since T8.9 (`resolveWord`, `lib/icons.ts`); spec 04 §3–4
now describe the resolution and the responses, and §5 below is kept as the design. v1.2 (M9,
approved 2026-12-23) adds three sets, an allow list, aliases to icons and several drawings per
word; those parts are marked.*

Quick, Draw! alone covered 381 of skribbl.io's 3,689 English words (10.3%; 590 with v1.2's
aliases). Outline icon sets name thousands of everyday things, and their icons are already line
drawings. This spec turns them into drawings in the same format as Quick, Draw!'s and serves them
for words Quick, Draw! doesn't have. Numbers here come from `docs/reports/coverage-m8.md` (v1.1)
and `docs/reports/coverage-m9.md` (v1.2).

## Decisions (approved 2026-12-22)
1. **Per-set npm packages, not `@iconify/json`.**
   - The pipeline uses `@iconify-json/tabler`, `@iconify-json/lucide` and `@iconify-json/ph`.
     These have the same files, from the same publisher (Iconify), as `@iconify/json`.
   - `@iconify/json` holds all 313 sets: about 850 MB unpacked, installed by every `pnpm install`.
     The per-set packages are a few MB each.
   - **Pinned exactly** in `scripts/icons/package.json`, because the upstream metadata (§2) must
     match them.
2. **The set order is Tabler → Lucide → Phosphor.** Material Symbols was compared and is not used.
   Its icons only drew words no other set has, and none of the 8 such words in the preview was good.
3. **Icons come before Quick, Draw!'s partial rule** (§2): rules 1–4, then icons, then rule 5.
4. **One drawing per word**, from the first set in order whose icon passes the filter and the
   review.
5. **Fill-based icons are traced as outlines.** Phosphor draws each line as a filled shape, so its
   trace is the shape's edge, two parallel lines. Skeletonizing is a v2 idea.
6. **The automatic filter, then a review by eye** (§2, §8):
   - The filter drops icons in symbolic categories (arrows, letters, numbers, math, text,
     system/UI…) and icons with lettering.
   - The review rejects what is left that doesn't read as the word.
   - Both are applied when the data is built, so the API serves only filtered, reviewed data.
7. **Every clean name that passes the filter and the review is served**: 4,795 words (9,296 in
   v1.2), so custom words work too. Only the words on the list are reviewed by eye.

**v1.2, approved 2026-12-23 (M9):**
8. **Three more sets after the first three:** Fluent Emoji High Contrast, hand-picked Material
   Design Icons, Game Icons (§1). They come last, so a name an earlier set has keeps its first
   picture. 24 list words still start with another picture than in v1.1, a closer one each time:
   - 21 were drawn by rule 5, from their last word: "polar bear" was a bear, "top hat" a hat;
   - 3 were drawn by a singular or plural and now have an icon of their own name: beans, boots,
     grain.
9. **CC BY 3.0 is allowed,** for Game Icons, with its artists credited (§6).
10. **An allow list** (§2) brings back good pictures that whole categories lose (Tabler's Bible,
    canary, spray), and picks the Material Design Icons one by one.
11. **A key keeps every usable icon,** not only the first one (§4), so "Draw another" (spec 01) has
    something to draw. This replaces decision 4's "one drawing per word"; the first icon is still
    the one a turn starts with.
12. **Aliases can point to icons** (spec 04 §3).

## 1. Sets and licences
**Criteria for a set:**
- **Permissive licence.** Its `info.json` `license.spdx` must be on the allowlist: `MIT`, `ISC`,
  `Apache-2.0`, `CC-BY-4.0`, `CC0-1.0` or, since v1.2, `CC-BY-3.0`.
  - The check runs on every run, from the installed package's own metadata (`refuseSet` in
    `scripts/icons/src/sets.ts`). A set without an SPDX id, or with another one, stops the run.
- **Outline style.** Line icons, not filled glyphs. *(v1.2: the three new sets are filled shapes,
  drawn as outlines like Phosphor's. What doesn't read that way is rejected in the review.)*
- **Not a logo set.** A set whose Iconify `category` is "Logos" stops the run.
- **One colour.** A set with `palette: true` (multicolour) stops the run.
- **Upstream categories exist** for its icons (§2), *(v1.2)* or its icons are pictures of things by
  design: Game Icons.

**Checked 2026-12-22**, from each package's `info.json`:

| Order | Set (prefix) | Iconify package | Set version | Licence (SPDX) | Author | Geometry |
|---|---|---|---|---|---|---|
| 1 | Tabler Icons (`tabler`) | `@iconify-json/tabler@1.2.53` | 3.60.0 | MIT | Paweł Kuna | strokes (centerlines) |
| 2 | Lucide (`lucide`) | `@iconify-json/lucide@1.2.168` | (not stated; 1.94.0, see §2) | ISC | Lucide Contributors | strokes |
| 3 | Phosphor (`ph`) | `@iconify-json/ph@1.2.2` | 2.1.1 | MIT | Phosphor Icons | filled shapes |
| 4 *(v1.2)* | Fluent Emoji High Contrast (`fluent-emoji-high-contrast`) | `@iconify-json/fluent-emoji-high-contrast@1.2.6` | (not stated) | MIT | Microsoft Corporation | filled shapes |
| 5 *(v1.2)* | Material Design Icons (`mdi`), only names on the allow list | `@iconify-json/mdi@1.2.3` | (not stated) | Apache-2.0 | Pictogrammers | filled shapes |
| 6 *(v1.2)* | Game Icons (`game-icons`) | `@iconify-json/game-icons@1.2.4` | (not stated) | CC-BY-3.0 | Lorc, Delapouite and contributors | filled shapes |

*(v1.2)* A set that states no version, in Iconify or upstream, gets its Iconify package's version in
`index.json` and NOTICE.txt.

**Compared and not used:**
- Material Symbols (Apache-2.0, decision 2).
- *(v1.2)* EmojiOne Monotone (CC BY 4.0): after Fluent it had 7 words of its own.
- Iconoir (MIT), IconPark Outline (Apache-2.0) and Hugeicons (MIT): see the first report.

**Styles within a set:**
- Tabler: the plain name is the outline. `-filled` variants are never used.
- Lucide: one style.
- Phosphor: the plain name is "regular". `-thin`, `-light`, `-bold`, `-fill` and `-duotone` are
  never used.

## 2. Matching words to icons
### Clean names (`buildCleanIndex`, `scripts/icons/src/sets.ts`)
A set's **clean names** are its icon names without the style suffix: the suffixes from its
`metadata.json`, plus Tabler's `filled`. A clean name is kept only if all of these hold:
- the chosen style exists for it;
- the icon isn't `hidden`. Iconify keeps deprecated icons as hidden; Lucide's brand logos are
  hidden icons;
- it isn't a brand:
  - no `brand-` prefix (Tabler);
  - no `-logo` suffix (Phosphor);
  - not in a category named Brand, Brands, Logo or Logos, *(v1.2)* or "Brand / Logo" (MDI);
- if it is an Iconify alias, the alias isn't hidden and has no rotate or flip. Alias chains are
  followed to the real icon, which can have another name: Tabler's `grid` is `layout-grid-add`.

**Only whole names match.** A word matches the icon whose clean name is exactly the word, never a
longer name:
- "bell" matches `bell`, never `bell-off`, `bell-ringing` or `bell-filled`;
- "car" never matches `car-crash`.

Clean names: Tabler 5,423, Lucide 2,441, Phosphor 1,440, *(v1.2)* Fluent 1,595, MDI 166 (the
allowed ones) and Game Icons 4,136; 12,995 distinct (7,975 in v1.1).

### The automatic filter (`scripts/icons/src/filter.ts`)
Applied to every icon before matching uses it. A dropped icon gives way to the next set's icon for
the word.

**1. Symbolic categories.**
- **Where they come from.** Iconify's packages have no categories for these sets, so they come
  from each project's own metadata, at the version matching the Iconify package
  (`src/upstream.ts`):

  | Set | Source | Categories per icon |
  |---|---|---|
  | Tabler | `@tabler/icons@3.60.0` (dev dependency), `icons.json` | one |
  | Lucide | `icons/<name>.json` in the GitHub repository, release 1.94.0, commit `4efd784`. No npm package has them. Downloaded once by commit, checked against a pinned SHA-256 of the files' names and texts, cached in `out/upstream/` | several |
  | Phosphor | `@phosphor-icons/core@2.1.1` (dev dependency), its `icons` catalog | several |

- **From Iconify's own package** *(v1.2)*: Fluent's `metadata.json` does list categories, one per
  icon, so nothing else is downloaded. MDI's lists them for only 5,146 of its 7,205 icons, and its
  names are picked one by one anyway, so only its brand category is used (above). Game Icons has
  none. Only the lettering rules apply to those two.
- **Matching the Iconify package.**
  - Lucide 1.94.0 is the release `@iconify-json/lucide@1.2.168` was built from. The Iconify package
    came out the next day, and both have exactly the same 2,199 icon names.
  - Every run checks that each set's upstream version equals the Iconify package's (Tabler,
    Phosphor), and that the upstream metadata lists the icons the set would use.
  - More than 1% unlisted stops the run: the two are out of step. Today, 0 are unlisted.
- **The rule:** an icon is dropped when **every** category it has is on its set's symbolic list.
  An icon also filed under a concrete category (Phosphor's `bell`: objects + system) stays. An
  icon its upstream doesn't list gets only the lettering rules.

  | Set | Symbolic categories dropped |
  |---|---|
  | Tabler | Arrows, Badges, Brand, Charts, Currencies, Database, Development, Extensions, Laundry, Letters, Logic, Math, Numbers, Symbols, System, Text, Version control, Zodiac |
  | Lucide | account, arrows, charts, connectivity, cursors, development, files, layout, letters-digits, math, notifications, social, text |
  | Phosphor | arrows, brands, editor, system |
  | Fluent *(v1.2)* | Flags, Symbols |
  | MDI, Game Icons *(v1.2)* | none: MDI's names are picked one by one; Game Icons has no categories |

- **Not dropped:**
  - Shapes: guessable drawings in skribbl.io.
  - Gender: its sign icons are named `gender-*`, which no word matches; its list matches are the
    figures `man` and `woman`.
  - Media, Communication and Photography: mixed. Players' controls are named `player-*`.
  - Phosphor's design, office and communications: mixed, mostly objects.
  - What these let through is left to the review.

**2. Lettering:** icons that show letters or digits, of any script, or a currency sign. Writing
the word, or a hint of it, is what skribbl.io players report.
- **By name:** a token of the icon's name is any of these:
  - a single letter: "a-b", "play-card-k", but not "t-shirt", "u-turn", "x-ray", *(v1.2)* "t-rex" or
    "jack-o-lantern";
  - a number, unless it is the last of several tokens (a variant: "rows-2");
  - a code with digits: "3d", "4g", "mp3", but not a size like "3x3";
  - a lettering word: letter, text, type, heading, translate, abbreviations drawn as letters (pdf,
    vr, hd, ai, http…), currency names (dollar, euro, bitcoin…), Greek letters, celsius and
    fahrenheit.
- **By eye:** `scripts/icons/data/lettering.json` lists icons whose names don't show their
  lettering, each with what it shows: `tabler:parking` (P), `lucide:coins` (1), `ph:exam` (A+),
  `game-icons:ace` (A), `game-icons:bank` (a currency sign).
  - v1.1 looked at the 650 candidates for list words that the other rules leave: 6 have lettering.
  - *(v1.2)* **Every icon** the other rules leave was looked at, list word or not, since custom
    words and aliases reach them all: 10,747 icons on 23 contact sheets. The list has 192 now:
    Tabler 97, Game Icons 44, Phosphor 26, Fluent 15, Lucide 10.
- **Not lettering:** punctuation and math signs (`*`, `#`, `∅`, `</>`) are left to the review.
- **The name rule leans toward dropping.** Over the whole index it drops 695 clean names; the list
  above drops 193 more. Most of the 695 are names with modifiers that no word matches anyway
  (`basket-x`, `camera-dollar`, `message-2-ai`).

**3. The allow list** *(v1.2, T9.4)*, `scripts/icons/data/allow.json`: names picked by eye.
```json
{ "version": 1, "names": ["mdi:whiskey", "tabler:spray"] }
```
- 190 names: 166 of MDI, 20 of Tabler, 2 each of Lucide and Phosphor.
- An entry is `<set>:<clean name>`, the name a word matches, not the icon behind it: MDI's icon
  `liquor` is allowed as `mdi:whiskey` only, not under its other names.
- An allowed name passes the category rule.
- **MDI is allow-list only:** none of its other names is used. It is an interface set, and by eye
  only about half of its icons for list words were pictures of the word.
- The lettering rules, the brand rule and the review's rejects still apply to allowed names.
- Sorted, without duplicates; a name its set doesn't have stops every command.

**Effect** on the list's words (the reports have the details), counted as the API matches:

| | v1.1 | v1.2 |
|---|---|---|
| Icons draw, before the filter | 492 | 2,031 |
| …after the filter | 427 | 2,013 |
| …after the review's rejects (§8) | 390 | 1,987 |
| Words that lost their icon to the filter | 65 | 18 |
| Clean names served, of all | 4,795 of 7,975 | 9,296 of 12,995 |

- **The words count aliases to icons,** in v1.2.
- **A dropped icon often has a replacement.** Lock: Tabler's is "System", so Lucide's is used. Tool:
  Tabler's `tool` is "System", so its `tools` is used. In v1.2, 144 words moved to a later icon
  because of the filter or the review.
- **The 18:** language, Bitcoin, heading, parking, ace, menu, sheet, app, Mercury, bleach, braces,
  Uranus, text, copy, Pluto, fold, exam, translate.

### Word → icon key (`iconKey`, `iconKeyForms` in `packages/shared/src/words/resolve.ts`)
1. **Key:** `normalizeWord(word)` (spec 04 §3), then spaces become hyphens. "Fire extinguisher" →
   `fire-extinguisher`.
2. **Tried in order:** the key, the key minus a final `s`, minus a final `es`, plus `s`. The first
   one that names a usable icon wins. "boots" → `boot`; "beans" → `bean`.
   - The forms are tried over the served keys, so they come before the sets: an exact name in a
     later set beats a plural form in an earlier one. "scales" → `ph:scales`, not `lucide:scale`.
     And a form saves a word whose own icon was dropped: "tool" → `tabler:tools`.
   - Run together ("fastfood" ↔ "fast-food") is not tried.

### Resolution order (`resolveWord`, `packages/shared/src/words/resolve.ts`, built in T8.9)
1. The Combination rule: a word with `+` matches nothing here; the extension splits it (spec 07
   §6).
2. *(v1.2)* **Rejected words** (`deniedWords`, §4) and their plurals match nothing, whatever could
   draw them (spec 04 §3).
3. The alias file's deny list (spec 04 §3) stops the **Quick, Draw!** rules for the word. Icons are
   still tried: the deny list exists for wrong partial matches.
4. Quick, Draw! rules 1–4: exact, alias, plural, run together.
5. **Icons** (above), using the served keys (§4), so a filtered, rejected or unconvertible icon is
   never matched.
6. *(v1.2)* **Icon aliases** (spec 04 §3): the word, or its singular or plural, mapped to a served
   key.
7. Quick, Draw! rule 5: partial, the last word of a 2–3 word phrase.
8. No match.

`resolveCategory` stays as it is, with its tests, and `resolveWord` calls it. Its result:
- `{ source: "quickdraw", category, via }`;
- `{ source: "icons", key, keys, via: "icon" | "icon-alias" }` *(v1.2: `keys`, spec 04 §3)*;
- or `null`.

**On the word list,** after the filter and the review (2026-12-23, counted with `resolveWord`):

| Drawn by | v1.1 | v1.2 |
|---|---|---|
| Quick, Draw! rules 1–4 | 325 | 534 |
| Icons, by name | 390 | 951 |
| Icon aliases | | 1,036 |
| Rule 5 | 48 | 27 |
| **All** | **763 (20.7%)** | **2,548 (69.1%)** |

- Icons beat rule 5 for 29 words (8 in v1.1).
- The other 1,141 words have no drawing: names of people, brands, places and characters (297 are
  capitalized), actions and ideas that no icon shows.

## 3. From an icon to strokes (`scripts/icons/src/`)
**1. Parse the icon body** (`svg-body.ts`). Iconify stores the inside of the `<svg>` element.
- **Elements handled:** `g`, `path`, `circle`, `ellipse`, `rect` (with `rx`/`ry`; a missing one
  takes the other's value), `line`, `polyline`, `polygon`.
- **Attributes handled:** `fill`, `stroke` and `transform`, inherited through `g`. SVG's initial
  values apply: fill black, stroke none.
- **Transforms:** `matrix`, `translate`, `scale`, `rotate` (with a center), `skewX`, `skewY`,
  composed from the outside in.
- **Left out:**
  - unpainted shapes (fill and stroke both none), such as Tabler's invisible 24×24 box;
  - shapes with `opacity` below 0.5, `display="none"` or `visibility="hidden"`;
  - a painted channel whose `fill-opacity` or `stroke-opacity` is below 0.5.
- **Refused:** any other element (`defs`, `use`, `mask`, `text`, …), `mask`, `clip-path`,
  `filter`, `marker-*` or `style`. The icon is skipped and the next set's icon is used. This is
  rare: `tabler:file-isr` (it uses `<defs>`), and *(v1.2)* 10 of Fluent's, among them the deer, the
  piñata and five coloured hearts.
- **A clip to the whole box** *(v1.2)* cuts nothing off, so it is ignored: exactly
  `M0 0h<width>v<height>H0z`. 71 of Fluent's icons have one, the moose and the goat among them.

**2. Flatten paths to polylines** (`svg-path.ts`, `flattenPath`):
- **Commands:** every path command, absolute and relative: M, L, H, V, C, S, Q, T, A, Z. Extra
  pairs after M are lines.
- **Z** closes the subpath back to its start.
- **Curves** are cut into segments about `step` long, measured along the control polygon: at least
  1 and at most 128 segments.
- **Arcs** are converted from endpoints to a center (SVG 1.1 §F.6.5), with radii scaled up when too
  small (§F.6.6). A zero radius makes a line; an arc ending where it starts is dropped.
- **Step:** the icon's larger side ÷ 128, so about 2 units of the 256 box.
- **Circles and ellipses** become 8–128 points, starting at the top.
- Bad path data throws. The icon is skipped, as for refused elements. So does a number too large
  to be finite ("1e999"), and an `opacity` that is neither a number nor a percentage *(hardened in
  T8.8; an unreadable opacity used to count as opaque)*. An empty `opacity` counts as absent.

**3. Make a drawing** (`to-drawing.ts`, `toDrawing`). This is the same format and limits as the
Quick, Draw! pipeline (spec 04 §2):
- **Scale:** the strokes' bounding box is scaled so its larger side is **255**, placed at the top
  left (0, 0), and rounded to integers. Consecutive duplicate points are dropped; a stroke that
  shrinks to one point stays, as a dot.
  - Every drawing fills the box, so a small icon (`lucide:dot`) draws as a big shape. The review
    judges that.
- **Simplify:** RDP with ε 2 (`rdpSimplify` from `packages/shared`). If the drawing is over 400
  points, try ε 3, then ε 4.
- **Limits:** **1–50 strokes** and **2–400 points**, or the icon is skipped. *(v1.2: 25 strokes
  before, Quick, Draw!'s limit, which no icon of the first three sets reached. 102 icons of the new
  sets are over it, a chainsaw, bagpipes and a pharaoh among them. All but one, a keyboard, are
  within the new limits.)*

**How fill-based icons trace:** Phosphor's regular icons are filled shapes whose edges run around
each line, so the drawing outlines every line, a "tube". The review page marks such cards yellow.

## 4. Data files (`apps/api/public/data/icons/`, written by `pnpm --filter icons build-data`, T8.8)
**`index.json`**, type `IconIndex` in `packages/shared/src/data.ts`:
```json
{ "version": 2, "dataHash": "…16 hex…", "generatedAt": "2026-…Z",
  "sets": [
    { "prefix": "tabler", "name": "Tabler Icons", "version": "3.60.0",
      "package": "@iconify-json/tabler@1.2.53", "author": "Paweł Kuna",
      "licence": "MIT", "licenceUrl": "https://github.com/tabler/tabler-icons/blob/master/LICENSE",
      "attribution": "Tabler Icons by Paweł Kuna, MIT" },
    …
  ],
  "keys": ["abacus", "abbot-meeple", "…"],
  "deniedWords": ["new"] }
```
- **`keys`:** every served key, sorted; the file is 136 KB. The API bundles it, so it can resolve
  words without reading a bucket.
- **`deniedWords`:** `review/deny.json`'s `words`, sorted: nothing draws these or their plurals (§2,
  step 2). *(Added 2026-12-23, with the first review.)*
  - *(v1.2)* A key named after one stays served, for the words that borrow it through an alias.
    Rejecting a word and rejecting an icon are separate things (§8). Before, the key was left out,
    which would have taken those words' pictures away unseen.
- **`sets[].authors`** *(v1.2)*: the artists of a set whose licence asks for each one's name (§6):
  `{ "name": "Lorc", "url": "http://…", "icons": 1387 }`, with `licence` where it isn't the set's.
  `icons` counts the different icons of theirs in the buckets, most first.
- **`dataHash`:** the first 16 hex digits of the SHA-256 of the bucket files' bytes, in bucket
  order, then `deniedWords`, one per line. *(Changed 2026-12-23, T8.8: a new denied word can change
  what is served without changing a bucket, and health's `iconsHash` must show it.)*
- **`generatedAt`:** when the index last changed. `build-data` leaves `index.json` as it is when
  everything but this field is the same.

**`<c>.json`**, one per first character of the key; 26 files, a to z. Type `IconBucket`.
*(v1.2, T9.3: format version 2; in version 1 a key held one icon, not a list.)*
```json
{ "icons": {
  "lock": [ { "set": "lucide", "icon": "lock", "strokes": [[[..],[..]]] },
            { "set": "ph", "icon": "lock", "strokes": [[[..],[..]]] } ]
} }
```
- **Drawing id:** `<set>:<icon>`, e.g. `lucide:lock`.
- **Size, as built:** 9,296 keys; **5.97 MB** in 26 buckets, the largest `s` at 735 KB;
  `index.json` 136 KB. (v1.1: 4,795 keys, 1.56 MB, the largest 208 KB.) A request reads only the
  buckets of its word's keys.
- **Which icon comes first:** the first set in order whose icon converts, passes the filter and
  isn't rejected. As built: Tabler 2,650 keys, Lucide 1,363, Phosphor 635, Fluent 1,069, MDI 131,
  Game Icons 3,448.
- **The others** *(v1.2)*: the later sets' icons that pass the same tests, in set order. The API
  puts a word's icons in their final order and drops near-copies (spec 03 §7); the files keep them
  all, so a changed rule needs no rebuild. As built: 10,827 icons; 1,026 keys have 2 to 5.

**Deterministic:** the same packages and lists (lettering, allow, deny) give the same bytes. Checked:
two runs of `build-data` leave every file unchanged, and a test rebuilds every set but Lucide and
compares (§9).

**What `build-data` refuses** (the run stops, nothing half-written):
- a set whose licence, category or palette fails §1;
- a `deny.json` or `lettering.json` entry naming an icon no shipped set has, so a typo can't
  silently reject nothing; *(v1.2)* or an `allow.json` name its set doesn't have;
- a converted drawing outside the format: integers 0–255, x and y of the same length, §3's limits;
- an unexpected error converting an icon, with the icon's id;
- *(v1.2)* an icon of a CC BY set whose author isn't known (§6).

**Writing:** each file goes to a temporary name, then is renamed. Buckets left without keys are
deleted; other files in the folder are left alone. `index.json` is written last. *(v1.2)* Then the
artists' lines in `NOTICE.txt`, and the extension's list of credits (§6).

## 5. API changes
### `GET /api/v1/drawing` (spec 04 §4)
- **Every match** gains `source: "quickdraw" | "icons"`.
- **Icon matches** look like this:
  ```json
  { "matched": true, "word": "lock", "category": "icons:lock", "via": "icon", "source": "icons",
    "drawings": [ { "id": "lucide:lock", "strokes": [[[..],[..]]], "width": 256, "height": 256 } ],
    "attribution": "Lucide by Lucide Contributors, ISC",
    "set": { "prefix": "lucide", "name": "Lucide", "author": "Lucide Contributors",
             "licence": "ISC", "licenceUrl": "https://github.com/lucide-icons/lucide/blob/main/LICENSE" } }
  ```
  - **`category`** is `icons:<key>`. The prefix keeps icon words apart from Quick, Draw! category
    names in the extension's per-category cache.
  - **`via`** gains `"icon"`.
  - **`attribution`** stays a string at the top level, so v1.0 clients keep working.
  - **`set`** is the per-set attribution, for icons only.
- **v1.0 copies** of the extension check only that these fields are strings and that the drawings
  have strokes. They draw icon words without an update.
- **The drawing route** reads `public/data/icons/*.json`. `next.config.ts` adds them to its
  `outputFileTracingIncludes`.

### `GET /api/v1/resolve` (spec 07 §5)
The same `resolveWord`, so `source` is `"icons"` for icon words.

### `GET /api/health`
Gains `icons` (the number of keys), `iconsVersion` and `iconsHash`.

### `GET /api/v1/categories`
Unchanged.

## 6. Attribution and licences
The icon licences ask for their copyright and permission notice to go with copies. The traced
drawings are derived from the icons, so:
- **`apps/api/public/data/icons/NOTICE.txt`** holds each set's licence text, with its copyright
  line.
  - Copy the texts from each set's upstream LICENSE at the matching version, for example
    `@tabler/icons@3.60.0` and `@phosphor-icons/core@2.1.1` ship theirs. Don't write them from
    memory.
  - It is served as a static file at `/data/icons/NOTICE.txt`.
  - The pipeline refuses to build if a set has no section in it.
  - **As built (T8.10, 2026-12-23):** an intro, then a section per set. Each starts with a block of
    `#` lines holding `## <name> (<prefix>) <version>, <licence>`, the licence URL and where the
    text came from.
    - Tabler and Phosphor: the LICENSE their installed packages ship.
    - Lucide: the LICENSE at commit `4efd784` (release 1.94.0, §2), downloaded once; no npm package
      we install ships it. It has a second part: the MIT notice (Cole Bemis) of the Feather icons
      Lucide grew from, about 120 of them, `lock` among them. The whole text is kept.
  - **The check** (`scripts/icons/src/notice.ts`, run by `build-data` before it writes): every
    shipped set has a licence source and a section; the section's title matches the set; its text
    equals the package's LICENSE (Tabler, Phosphor) or has the pinned SHA-256 (Lucide). A new set
    needs a section by hand and a source in `LICENCE_SOURCES`.
  - **v1.2's sets (T9.4)**, each at a pinned commit, since no package we install ships its text:
    - Fluent: the repository's LICENSE (MIT).
    - MDI: the repository's LICENSE, then the Apache License 2.0 itself, which it only links to and
      which asks to go with copies (its §4a). A section can hold several texts, one after another.
    - Game Icons: the repository's `license.txt`, which names its 35 contributors and asks for
      "Icons made by {author}".
    - The intro says what CC BY 3.0 and Apache 2.0 also ask for: the licence's address, that the
      drawings were changed (traced as lines, scaled, simplified), and the artists' credit.
- **Popup About** (spec 05 §2): a second line under Quick, Draw!'s:
  > Icons: Tabler Icons (MIT), Lucide (ISC), Phosphor (MIT), Fluent Emoji High Contrast (MIT),
  > Material Design Icons (Apache-2.0), Game Icons by Delapouite, Lorc and 32 others (CC BY 3.0).
  > Licences

  *(v1.2)* The sets are in the index's order, and "CC-BY-3.0" shows as "CC BY 3.0". A CC BY set names
  its two artists with the most icons, and all of them are listed below the line (next).
  - "Licences" links to NOTICE.txt.
- **Welcome page** *(T8.12)*: the popup's line and link, in its footer (spec 05 §4).
- **README credits:** the same sets and licences, and a link to NOTICE.txt.
- **Store listing:** the long description says "and open icon sets".

**Every artist by name** *(v1.2, asked for by the user 2026-12-23)*. CC BY asks for the author of each
work, and Game Icons' licence says how: "Icons made by {author}".
- **Which sets:** those whose licence is a CC BY one. Checked for the others, 2026-12-23:

  | Set | Licence | Names to give |
  |---|---|---|
  | Tabler Icons, Phosphor, Fluent Emoji | MIT | the copyright holder, in the notice in NOTICE.txt |
  | Lucide | ISC | the same; and for the icons it took from Feather (37 of those we serve), Cole Bemis: MIT, the second notice in its section |
  | Material Design Icons | Apache-2.0 | what its files carry: no NOTICE file, and no notice in any of its 7,447 icons. Its metadata names an author per icon, which the licence doesn't ask for |
  | Game Icons | CC BY 3.0 | **each icon's artist** |
  | Quick, Draw! | CC BY 4.0 | Google; the players who drew are anonymous |
- **Who made what:** `scripts/icons/data/authors.json` gives each icon's artist, and each artist's name,
  address and licence. Three of them put their icons in the public domain (CC0).
  - `pnpm --filter icons authors` writes it, from Game Icons' repository at the commit of its licence
    text above: one folder per artist, and `license.txt` with their names. Run it again when the
    Iconify package changes.
  - **An icon is matched by its drawing, not only its name,** since 63 names are in two folders. As
    traced, each icon is at most 0.6 units (of 255) from its artist's file, and the nearest other
    file of that name is 4 away. The command stops unless exactly one file is within 1.
  - Two folders aren't named as in `license.txt`, and take their names from game-icons.net:
    `lucasms` is Lucas; `various-artists` is "Various artists", CC0, from Wikimedia Commons.
  - Icons the converter can't draw are left out; they are never served.
- **`build-data` counts them** per artist, over the icons in the buckets, and stops at an icon with no
  artist. It writes the result to three places, so no count is kept by hand:
  - `index.json` (§4);
  - NOTICE.txt, in the title block of the set's section: a line per artist, with the address, the
    licence where it isn't the set's, and the count;
  - `apps/extension/src/popup/icon-credits.json`, which the popup and the welcome page show. A test
    checks it against `index.json`'s `sets`.
- **In the popup's About:** "Icon artists (34)", collapsed; open, "Icons made by Delapouite (1,945),
  Lorc (1,387), … Viscious Speed (121, CC0), …". **On the welcome page** the same text, always shown.

## 7. The pipeline (`scripts/icons`, package `@autosketch/icons`)
| Command | What it does |
|---|---|
| `pnpm --filter icons review` | Serves the review page (§8) at http://127.0.0.1:3200 (`--port=`), with "Export rejects" saving `review/deny.json`. Stop it with Ctrl+C. *(v1.2)* `--sample=150 --seed=1` shows a random sample of the new words (§8), `--words=a,b` only those words. |
| `pnpm --filter icons preview` | The same page as a file, `out/preview.html`, with the same options. Its export downloads `deny.json`. |
| `pnpm --filter icons coverage` | The report's numbers: before and after the filter, per-set drops, lost words, words drawn under another form, Combination odds, whole-index counts, *(v1.2)* what changed since the last release, which set each new word's picture comes from and that set's licence, and how many words have another picture. Writes `out/coverage.json`. `--extra=<prefixes> --extra-dir=<dir>` compares more sets, unfiltered. `--save-answers=<release>` writes `data/answers.json` (below). |
| `pnpm --filter icons build-data` | Writes `apps/api/public/data/icons/` (§4) and the credits (§6), and prints, per set, what happened to its clean names and which keys it serves. |
| `pnpm --filter icons authors` | *(v1.2)* Writes `data/authors.json`: who made each icon of the CC BY sets (§6). Downloads Game Icons' repository, 3 MB. |

**Every command:**
- checks licences (§1) and upstream versions (§2);
- applies the automatic filter and `review/deny.json`.

**What ships** *(T8.12, 2026-12-23)*: `coverage`, `review` and `preview` match words with the
API's own `resolveWord`, over the committed `apps/api` data (`index.json`, `aliases.json` and the
icon index and buckets of §4), put together by the same `wordDataFrom` the API uses
(`packages/shared/src/words/resolve.ts`). So they show what the API answers, plural forms
included, with no copy of the rules. If the committed data is older than the sets, the filter or
`deny.json`, they print a warning naming the words that differ; run `build-data`.

**The last release's answers** *(v1.2, T9.6)*, `scripts/icons/data/answers.json`: what drew each list
word in the last release (now v1.2), e.g. `"garbage": "lucide:trash"`. The coverage report and the
review page compare with it, to show which words and first pictures are new.
- It holds only the words AutoSketch draws, with our own answers, so the word list itself still
  isn't in the repository.
- Save it once per release, when the data ships: `pnpm --filter icons coverage --save-answers=v1.2`.

**Downloads,** cached in `out/` (gitignored):
- the word list, by pinned revision and SHA-256;
- Lucide's metadata (§2).

**Dependencies:** the Iconify and upstream packages are dev dependencies of `scripts/icons`.
Nothing from them reaches the extension. The API gets only the built JSON.

## 8. The review (`pnpm --filter icons review`, `scripts/icons/review/deny.json`)
**What the page shows** *(rebuilt in v1.2, T9.6)*:
- **Every list word that icons or an alias draw,** or would draw with a reject undone: 2,254 in
  v1.2. Words that Quick, Draw! draws by their own name or by rule 5 aren't on it.
- **A word's pictures,** in the order the API tries them: each set's icon under the word's own name,
  then under its singular or plural (tagged "plural: <name>"), then under its alias's target.
  - Each is the drawing as AutoSketch sends it: polylines, at about the game's line width.
  - A Quick, Draw! alias has five of the category's drawings on one card, since a turn gets a
    random one.
- **What each picture is for:**
  - "used" (a green border): what a turn starts with;
  - "another 1, 2, …" (+1, +2 in the compact view): what "Draw another" gives next (spec 03 §7);
  - "looks like …": too close to one of those, so never drawn;
  - "not needed": an alias's icon, while the word has one of its own name.
- **The tags follow each click.** The page works them out with the API's own functions
  (`differenceOrder`, and `cardTags` in `review-tags.ts`): it embeds their source text
  (`TAG_LOGIC`), not a copy of the rules. The distances between drawings come with the page.
- **Alias words** say what they borrow: "garbage → trash", "puppy → dog".
- **Live counts,** at the top: the words still drawn, the rejects, and the list coverage with the
  current rejects (Quick, Draw! included) and the chance that 1 of 3 offered words is drawable.
- **Find and Show:** a search box, and which words to show:
  - new since the last release (`data/answers.json`, §7), which the page starts with;
  - another first picture than in it;
  - more pictures than in it, for "Draw another";
  - all of them, those still drawn, or those rejected or without a drawing.
- **Compact,** on at first: each word with its first picture large and its others small, several
  words in a row, to look through hundreds quickly. Turned off, it adds the original icons, the
  near-copies, captions, and what the filter dropped and why.
- **"Dropped by the automatic filter"** (collapsed, view only): the 18 words the filter emptied,
  with their icons and reasons, and per set the candidates each symbolic category removed.

**Deciding:**
- **Click a picture** to reject it, and the next one in line takes over. Click again to restore it.
  - An icon of the word's own name is rejected itself, for every word that uses it. The word isn't
    rejected: with no icon left it goes back to rule 5 or to nothing, and an icon from a set added
    later can draw it again.
  - *(v1.2)* On a word that borrows its picture through an alias, the click rejects the **word**: the
    icon is usually right for its own word.
- **Reject word** (✕ in the compact view) rejects the word for good: nothing draws it or its plural,
  now or later (§2, step 2). The plural's own card then says which reject it is: 'no drawing: "ring"
  is rejected'.

**A sample** *(v1.2, T9.6)*: `review --sample=150 --seed=1` shows that many of the words new since the
last release, picked at random.
- **Repeatable:** the words are put in the order of a hash of the seed and the word, and the first
  150 are shown. The same seed gives the same words; one that is no longer new makes way for the next
  in that order, and the others stay.
- **The count of rejects,** below the buttons and printed when the command starts: the words whose
  picture was rejected (the word itself, or the icon it came with), of all and by where the picture
  comes from: "12 of 150 rejected (8.0%). Game Icons 7 of 53, …". Rejects of further pictures, for
  "Draw another", don't count.
- After `build-data` the rejected words are no longer new, so read the count before it.

**Saving:**
- **Unsaved choices** are kept in the browser (`localStorage`) until exported, and restored on
  reload. Leaving with unsaved choices asks first; "Discard unsaved changes" drops them.
  - The draft keeps the list it started from, and is restored as its changes (rejects added and
    undone) applied to the current file, so rejects saved meanwhile are kept. A draft from before
    this (2026-12-23) only adds its rejects.
- **Export rejects:**
  - Served by `review`: it POSTs the list to the local server, which checks it and writes
    `scripts/icons/review/deny.json` (a temporary file, then a rename).
  - Opened as a file (`preview`): it downloads `deny.json`, to move into `scripts/icons/review/`.
- **No lost saves** *(2026-12-23)*. A page only saves over the list it loaded:
  - `GET /api/deny` gives the list's revision as its `ETag`: the first 16 hex digits of the
    SHA-256 of its written form (`listRevision`).
  - A save must send it as `If-Match`: without it, 428; if the file has changed since, 412 with the
    newer list. Saves run one at a time.
  - On 412 the page applies its own changes to the newer list and asks for another Export, so
    nothing anyone saved is lost.
  - Why: on 2026-12-23 a tab opened before another save exported its old state and overwrote 47
    rejects (TASKS T8.8).

**`review/deny.json`:**
```json
{
  "version": 1,
  "words": [
    "background"
  ],
  "icons": [
    "tabler:lane"
  ]
}
```
- **`words`:** rejected words, normalized (spec 04 §3). Nothing draws one or its plural, whatever set
  or source could: icons, aliases, Quick, Draw!, or as a part of a Combination word. Served as
  `deniedWords` (§4).
- **`icons`:** rejected icons, `<set>:<icon>` (the real icon name, after Iconify aliases). Never used,
  for any word. A word it was rejected for can still get another picture.
- **Two separate lists** *(v1.2)*: neither changes what the other does (§4, `deniedWords`).
- **Only the user takes an entry off,** by undoing it on the page or by saying so. *(2026-12-23: T9.6
  took "ring" and "sunshine" off, because the new sets had better pictures for them. That was a
  mistake; both are back.)*
- **Format:** one entry per line, sorted and without duplicates, so a review shows in `git diff` as
  the lines it changed. Prettier skips the file (`.prettierignore`), since it would fold short
  arrays onto one line.
- **Validation:** a malformed file stops every command, rather than being read as empty.

**The local server:**
- It listens on 127.0.0.1 only.
- It answers only requests whose Host is itself, which blocks DNS rebinding.
- It writes only for a JSON POST whose Origin is itself. A cross-site form can't send JSON without
  a preflight, which is never answered.
- Bodies are capped at 1 MB.
- If its port is taken, `review` says so and stops; another review server is probably running.

**Shared with two other reviews,** each with a list and a port of its own: the colour review of the scene
recipes (spec 11 §9a) and the review of rude doodles (spec 04 §2a). They have in common
the list's format and check (`review-list.ts`), saving, merging and drafts in the page
(`review-client.ts`), and the server (`review-server.ts`).

## 9. Tests
**200 tests** in `scripts/icons/src/*.test.ts` *(84 before T8.8, 116 before T8.12, 122 in v1.1)*:
- **Flattening and conversion:**
  - every path command, including arcs;
  - body parsing: inheritance, transforms, hidden shapes, refused features, *(v1.2)* a clip to the
    whole box;
  - scaling, simplification and each limit.
- **Sets and matching:** licence and brand rules, clean names and aliases, plural matching.
- **The filter:**
  - all-categories semantics, per-set lists;
  - the lettering rules and list;
  - sets without metadata;
  - *(v1.2)* the allow list: what it lets through and what it doesn't, its format, and names no set
    has.
- **Upstream metadata:**
  - the tar reader (ustar prefix, pax and GNU long names, checksums);
  - Lucide extraction and hashing;
  - installed versions equal the Iconify packages'.
- **The deny list:** parsing, normalization, the written form, read and write, the committed file,
  the revision.
- **Analysis** *(T8.12: through `resolveWord`)*: what ships, falling through to the next set and
  then to a plural form, rejected icons, icon-drawn words and rule 5, the agreement check against
  the built data, the icon options and their order, *(v1.2)* both kinds of alias.
  - *(v1.2)* **A rejected word and its plural stay undrawn when a new set has icons of both names;**
    the word's icon still draws another word that borrows it.
- **Shipped data** *(T8.12)*: the API's `WordData` from the committed files; a key with no bucket
  is refused; *(v1.2)* a category's sample drawings.
- **The last release's answers** *(v1.2)*: new, changed, same and lost words; the file's format.
- **The review page:** words, dropped words, coverage counts, escaping and embedded JSON; the
  merge rules it embeds, run as the page runs them (a stale page's changes applied to the newer
  list, drafts old and new); *(v1.2)* the tags, by the functions and by the text the page embeds;
  alias words; what is new since the last release; every picture in the page once; which rejects
  leave a word without a drawing.
- **The sample** *(v1.2)*: the same words for the same seed, in whatever order the list is; one that
  goes away changes no other; every word has the same chance; new words only; the options; the count
  of rejects, by the functions and by the text the page embeds.
- **Where new words come from** *(v1.2)*: words per set, borrowed ones, ones nothing else draws; any
  licence but MIT, ISC, Apache-2.0 and CC BY is flagged.
- **The review server:** serving, saving, refusing other hosts and origins, bad bodies, sizes,
  paths and methods; the ETag, a save without `If-Match`, a stale save, two saves at once.
- **The build** *(T8.8)*: set order and fallback past an unconvertible, filtered or rejected
  icon; per-set counts; buckets by first character; a rejected word's icon kept *(v1.2)*;
  licence refusal; deny and lettering typos; the drawing check; the index's fields; determinism
  (the same bytes, `generatedAt` kept); a rewrite when only `deniedWords` or a set's metadata
  changes; stale buckets deleted, `NOTICE.txt` kept.
- **The committed data** *(T8.8)*: only the expected files; the sets in order; the `dataHash`;
  keys sorted, well formed, each in its bucket; nothing rejected or lettered served;
  `deniedWords` equal to `deny.json`'s words; every drawing in the format.
  - *(v1.2)* **It rebuilds every set but Lucide,** whose metadata comes from the network, and
    compares: no icon missing, none extra. So a change to a set, the filter or a list without a
    rebuild fails it.
- **The artists' credits** *(v1.2, §6)*:
  - reading `license.txt`; matching by drawing, two artists' icons of one name; a file missing, two the
    same, an unknown folder; counting, and stopping at an icon without an artist;
  - the lines in NOTICE.txt added, updated and taken out, with nothing else changed;
  - the committed files: every drawable Game Icons icon has its artist, and the counts in
    `index.json`, NOTICE.txt and the extension's list are the buckets' own.
- **The hardening** *(T8.8)*: numbers too large, unreadable and percentage opacities, non-finite
  coordinates, a 300,000-point shape.
- **In a browser** (Playwright, not in CI):
  - 2026-12-23: two tabs on the same list; the second tab's export is refused and merged, then
    saved with both rejects; a draft is restored on top of the file.
  - *(v1.2)* The tags equal what ships for all 2,254 words; each way to reject and undo, by mouse
    and keyboard; the page loads in about 0.5 s and a click takes about 30 ms.
  - *(v1.2)* The sample: each way to reject, the count after it, an export into a scratch list and a
    reload. On the whole page "glasses" goes with "glass" and comes back with it, "news" stays though
    "new" is rejected, and a rejected word isn't left to rule 5.

**Mutation checks,** 10, all caught:
- the Origin and Host checks;
- every → some in the category rule;
- the deny list ignored;
- no word normalization;
- variant numbers counted;
- the lettering list ignored;
- the page's coverage double-counting;
- *(2026-12-23)* the revision check skipped; the merge ignoring the newer list.

**T8.8's mutation checks,** 40: 39 caught, 1 that can't change anything.
- **Flattener (11):** relative L, extra pairs after M, S and T reflection, Z closing and resetting
  the point, the sweep flag (missed at first: no test had sweep 0 on a long arc; one added), the
  large-arc flag, radius scaling, the segment cap, infinite numbers.
- **Limits (7):** 26 strokes, one point over 400, the box size, ε 2 skipped, repeated points kept,
  non-finite coordinates. The seventh, "a single point is a drawing", can't be caught: once a
  shape has a size, it has two points 255 apart. The guard stays, and `drawingProblem` checks it
  again.
- **The drawing check (3):** over 255, fractions, unequal x and y.
- **Matching (5):** no hyphens, no normalization, no "-es", no "+s", a longer name matching.
- **The build (13):** rejected icons served, the filter ignored, a later set winning, denied words
  keeping their keys, phrases not hyphenated, deny and lettering typos, the licence check, the hash
  without `deniedWords`, the index kept on an equal hash alone, stale buckets kept, other files
  deleted, no upstream version.
- **The data (1):** `deny.json` changed without a rebuild.

**T8.9's tests** (2026-12-23):
- `packages/shared`: `iconKey` and `iconKeyForms`; `resolveWord` for each step of §2's order,
  `deniedWords`. *(v1.2: rewritten for the new rule. Every way to draw a word, one by one: the reject
  stops it, and its plural.)*
- `apps/api/test/icons.test.ts`: an icon answer, field by field; `all=1`; Quick, Draw! first;
  the 8 conflicts; rule 5 without an icon; `deniedWords`; Combination words; v1.0's response
  check on icon answers; every served key drawn, with `/resolve` agreeing; `loadIcon`.
- Health's icon fields; the contract test's icon example.
- The extension: an icon word drawn, `source` icons.

**T8.10's tests** (2026-12-23): `src/notice.test.ts`: parsing, each refusal (no section, no
source, another version, an edited text, a wrong hash), the build stopping, and the committed file
against the packages and the pin. The popup: the About line and link, and `ICON_CREDITS` equal to
the index's `sets`, *(v1.2)* artists included; each artist's name and count shown there and on the
welcome page.

**T8.12's checks** (2026-12-23), for matching with `resolveWord` in the scripts:
- `packages/shared`: `wordDataFrom` (its fields and the joiner; "tool" finds the `tools` key,
  "lock+tool" nothing).
- `scripts/icons`: `src/shipped.test.ts`, and the analysis and review page tests above, with the
  shipped data built by `buildIconData` the way `build-data` builds it.
- **Mutation checks, 12, all caught** (5 were missed at first, and tests were added): served from
  the old first-found icon; the form always "exact"; only the first form as options; options not
  deduplicated; another word's denied key kept; the agreement check ignoring rejects, or a denied
  word; review cards from the served icon only; the page's "ships" not set; a key with no bucket
  not refused; `wordDataFrom` dropping `deniedWords`, or with the wrong joiner.

**v1.2's checks** (T9.3–T9.6, 2026-12-23):
- **Mutation checks,** 83 of the code behind the data and its answers: 76 caught at first.
  - `packages/shared` 17 (the pictures' order, near-copies, aliases), the API 10 (`others`,
    `icon-alias`, health), `scripts/icons` 56 (sets, allow list, filter, build, notice, answers,
    review page).
  - **The 7 missed.** Three were code that changed nothing, now removed: a repeat check, a helper
    only a test used, a condition that was always true. Four had no test that could see them, and
    have one now: alias keys not normalized, an alias word's unused icons on the page, and two that
    the rebuild test above catches (Fluent's symbols let through, MDI without its allow list).
- **The reject rule, the sample and the licence table:** 40 more, all caught.
- **The artists' credits:** 34 more; 2 got through at first, and the test's example was fixed.
- **By eye** (Claude, before the user's review): every new set's candidate for a list word, every new
  alias next to its picture, and all 757 further pictures "Draw another" can give for list words.
  What was wrong is in `deny.json`, or was left out of the aliases.

## 10. Later
- More sets (§1).
- Skeletonizing fill-based icons into single lines.
- Icons as further pictures for Quick, Draw! words: "Draw another" gives them another of the 30
  drawings today, though a clean icon might be easier to guess. They would need a review first.
- The artist of each Game Icons drawing in the API's answer. Today its `attribution` names the set's
  two main artists; `data/authors.json` has the artist of each icon (§6).

*(Done in v1.2: the allow list, three more sets, aliases to icons.)*
