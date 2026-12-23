# Spec 08 — Icon source: line drawings from open icon sets

*Status: decisions approved 2026-12-22 (M8, v1.1); the review by eye was done on 2026-12-23
(`scripts/icons/review/deny.json`, §8). The pipeline's spike (T8.1) is in `scripts/icons/`, with
the automatic filter and the review tool. `build-data` (T8.8, 2026-12-23) writes the served data,
`apps/api/public/data/icons/`. The API serves it since T8.9 (`resolveWord`, `lib/icons.ts`); spec 04 §3–4
now describe the resolution and the responses, and §5 below is kept as the design.*

Quick, Draw! covers 381 of skribbl.io's 3,689 English words (10.3%). Outline icon sets name
thousands of everyday things, and their icons are already line drawings. This spec turns them into
drawings in the same format as Quick, Draw!'s and serves them for words Quick, Draw! doesn't have.
Numbers here come from `docs/reports/coverage-m8.md`.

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
7. **Every clean name that passes the filter and the review is served**: 4,795 words, so custom
   words work too. Only the words on the list are reviewed by eye.

**Open:** some good pictures are lost to whole categories, e.g. Tabler's "System" holds stopwatch,
spray, search and pray, and its "Development" a canary. 15 list words lose a good picture this way;
see the report's "What it removed". Keeping any of them would need an allow list, which this spec
doesn't have yet.

## 1. Sets and licences
**Criteria for a set:**
- **Permissive licence.** Its `info.json` `license.spdx` must be on the allowlist: `MIT`, `ISC`,
  `Apache-2.0`, `CC-BY-4.0` or `CC0-1.0`.
  - The check runs on every run, from the installed package's own metadata (`refuseSet` in
    `scripts/icons/src/sets.ts`). A set without an SPDX id, or with another one, stops the run.
- **Outline style.** Line icons, not filled glyphs.
- **Not a logo set.** A set whose Iconify `category` is "Logos" stops the run.
- **One colour.** A set with `palette: true` (multicolour) stops the run.
- **Upstream categories exist** for its icons (§2).

**Checked 2026-12-22**, from each package's `info.json`:

| Order | Set (prefix) | Iconify package | Set version | Licence (SPDX) | Author | Geometry |
|---|---|---|---|---|---|---|
| 1 | Tabler Icons (`tabler`) | `@iconify-json/tabler@1.2.53` | 3.60.0 | MIT | Paweł Kuna | strokes (centerlines) |
| 2 | Lucide (`lucide`) | `@iconify-json/lucide@1.2.168` | (not stated; 1.94.0, see §2) | ISC | Lucide Contributors | strokes |
| 3 | Phosphor (`ph`) | `@iconify-json/ph@1.2.2` | 2.1.1 | MIT | Phosphor Icons | filled shapes |

**Compared and not used:**
- Material Symbols (Apache-2.0, decision 2).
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
  - not in a category named Brand, Brands, Logo or Logos;
- if it is an Iconify alias, the alias isn't hidden and has no rotate or flip. Alias chains are
  followed to the real icon, which can have another name: Tabler's `grid` is `layout-grid-add`.

**Only whole names match.** A word matches the icon whose clean name is exactly the word, never a
longer name:
- "bell" matches `bell`, never `bell-off`, `bell-ringing` or `bell-filled`;
- "car" never matches `car-crash`.

Clean names: Tabler 5,423, Lucide 2,441, Phosphor 1,440; 7,975 distinct.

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
  - a single letter: "a-b", "play-card-k", but not "t-shirt", "u-turn" or "x-ray";
  - a number, unless it is the last of several tokens (a variant: "rows-2");
  - a code with digits: "3d", "4g", "mp3", but not a size like "3x3";
  - a lettering word: letter, text, heading, translate, abbreviations drawn as letters (pdf,
    vr, hd, ai…), currency names (dollar, euro, bitcoin…), Greek letters.
- **By eye:** `scripts/icons/data/lettering.json` lists icons whose names don't show their
  lettering. All 650 candidate icons for list words left after the category and name rules were
  looked at on 2026-12-22: 648 on a contact sheet, then `lucide:grid-3x3` and `lucide:rows-2`,
  which the name rule let back once it stopped counting sizes and variant numbers. Six have
  lettering:
  - `tabler:parking` (P);
  - `tabler:coin`, `lucide:receipt` ($);
  - `lucide:coins` (1);
  - `ph:virtual-reality` (VR);
  - `ph:exam` (A+).
- **Not lettering:** punctuation and math signs (`*`, `#`, `∅`, `</>`) are left to the review.
- **The name rule leans toward dropping.** Over the whole index it drops 536 icons. Most are names
  with modifiers that no word matches anyway (`basket-x`, `camera-dollar`, `message-2-ai`).

**Effect** on the list's words (the report has the details):
- Icons drew 492 list words before the filter and draw 427 after it.
- 33 moved to a later icon (e.g. lock: Tabler's is "System", so Lucide's is used; tool: Tabler's
  `tool` is "System", so its `tools` is used).
- 65 lost their icon.
- *(Counted as the API matches, T8.12; the first count said 426, 34 and 66.)*
- Over the whole index, 4,837 of 7,975 clean names pass.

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
2. The alias file's deny list (spec 04 §3) stops the **Quick, Draw!** rules for the word. Icons are
   still tried: the deny list exists for wrong partial matches.
3. Quick, Draw! rules 1–4: exact, alias, plural, run together.
4. **Icons** (above), using the served keys (§4), so a filtered, rejected or unconvertible icon is
   never matched. A word in `deniedWords` (§4) skips this step.
5. Quick, Draw! rule 5: partial, the last word of a 2–3 word phrase.
6. No match.

`resolveCategory` stays as it is, with its tests, and `resolveWord` calls it. Its result:
- `{ source: "quickdraw", category, via }`;
- `{ source: "icons", key, via: "icon" }`;
- or `null`.

**On the word list,** after the filter and the review (2026-12-23, recounted with `resolveWord` in
T8.12): 763 drawable words (800 after the filter alone).
- 325 from Quick, Draw! rules 1–4.
- 390 from icons, 8 of them words rule 5 would otherwise take (427 before the review).
- 48 from rule 5.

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
  `filter`, `marker-*` or `style`. The icon is skipped and the next set's icon is used. Only 1 of
  the 7,975 names is refused: `tabler:file-isr` uses `<defs>`.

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
- **Limits:** **1–25 strokes** and **2–400 points**, or the icon is skipped. No icon in the three
  sets is over a limit.

**How fill-based icons trace:** Phosphor's regular icons are filled shapes whose edges run around
each line, so the drawing outlines every line, a "tube". The review page marks such cards yellow.

## 4. Data files (`apps/api/public/data/icons/`, written by `pnpm --filter icons build-data`, T8.8)
**`index.json`**, type `IconIndex` in `packages/shared/src/data.ts`:
```json
{ "version": 1, "dataHash": "…16 hex…", "generatedAt": "2026-…Z",
  "sets": [
    { "prefix": "tabler", "name": "Tabler Icons", "version": "3.60.0",
      "package": "@iconify-json/tabler@1.2.53", "author": "Paweł Kuna",
      "licence": "MIT", "licenceUrl": "https://github.com/tabler/tabler-icons/blob/master/LICENSE",
      "attribution": "Tabler Icons by Paweł Kuna, MIT" },
    …
  ],
  "keys": ["abacus", "accessible", "…"],
  "deniedWords": ["new", "ring", "sunshine"] }
```
- **`keys`:** every served key, sorted; about 72 KB. The API bundles this file, so it can resolve
  words without reading a bucket.
- **`deniedWords`:** `review/deny.json`'s `words`, sorted. `resolveWord` gives these no icon,
  whatever key they would reach. It is needed because a word can reach a key that stays served for
  its own word: "ring" → `rings` (gymnastic rings) by the plural rule. *(Added 2026-12-23, with
  the first review.)*
- **`dataHash`:** the first 16 hex digits of the SHA-256 of the bucket files' bytes, in bucket
  order, then `deniedWords`, one per line. *(Changed 2026-12-23, T8.8: a new denied word can change
  what is served without changing a bucket, and health's `iconsHash` must show it.)*
- **`generatedAt`:** when the index last changed. `build-data` leaves `index.json` as it is when
  everything but this field is the same.

**`<c>.json`**, one per first character of the key; 25 files after the filter. Type `IconBucket`:
```json
{ "icons": {
  "lock": { "set": "lucide", "icon": "lock", "strokes": [[[..],[..]]] }
} }
```
- **Drawing id:** `<set>:<icon>`, e.g. `lucide:lock`.
- **Size, as built (2026-12-23):** 4,795 keys; **1.56 MB** in 25 buckets, the largest `c` at
  208 KB; `index.json` 72 KB.
- **Which icon:** the first set in order whose icon converts, passes the filter and isn't rejected.
  As built: Tabler 2,766 keys, Lucide 1,379, Phosphor 650.

**Deterministic:** the same packages, lettering list and deny list give the same bytes. Checked:
two runs of `build-data` leave every file unchanged.

**What `build-data` refuses** (the run stops, nothing half-written):
- a set whose licence, category or palette fails §1;
- a `deny.json` or `lettering.json` entry naming an icon no shipped set has, so a typo can't
  silently reject nothing;
- a converted drawing outside the format: integers 0–255, x and y of the same length, §3's limits;
- an unexpected error converting an icon, with the icon's id.

**Writing:** each file goes to a temporary name, then is renamed. Buckets left without keys are
deleted; other files in the folder (`NOTICE.txt`, T8.10) are left alone. `index.json` is written
last.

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
- **Popup About** (spec 05 §2): a second line under Quick, Draw!'s:
  > Icons: Tabler Icons (MIT), Lucide (ISC), Phosphor (MIT). Licences
  - "Licences" links to NOTICE.txt.
  - The list is a constant checked by a test against the icon `index.json`'s `sets`.
- **Welcome page** *(T8.12)*: the popup's line and link, in its footer (spec 05 §4).
- **README credits:** the same sets and licences, and a link to NOTICE.txt.
- **Store listing:** the long description says "and open icon sets".

## 7. The pipeline (`scripts/icons`, package `@autosketch/icons`)
| Command | What it does |
|---|---|
| `pnpm --filter icons review` | Serves the review page (§8) at http://127.0.0.1:3200 (`--port=`), with "Export rejects" saving `review/deny.json`. Stop it with Ctrl+C. |
| `pnpm --filter icons preview` | The same page as a file, `out/preview.html`. Its export downloads `deny.json`. `--count=30 --seed=8` or `--words=a,b` show some words only. |
| `pnpm --filter icons coverage` | The report's numbers: before and after the filter, per-set drops, lost words, words drawn under another form, Combination odds, whole-index counts. Writes `out/coverage.json`. `--extra=<prefixes> --extra-dir=<dir>` compares more sets, unfiltered. |
| `pnpm --filter icons build-data` | Writes `apps/api/public/data/icons/` (§4) and prints, per set, what happened to its clean names and which keys it serves. |

**Every command:**
- checks licences (§1) and upstream versions (§2);
- applies the automatic filter and `review/deny.json`.

**What ships** *(T8.12, 2026-12-23)*: `coverage`, `review` and `preview` match words with the
API's own `resolveWord`, over the committed `apps/api` data (`index.json`, `aliases.json` and the
icon index and buckets of §4), put together by the same `wordDataFrom` the API uses
(`packages/shared/src/words/resolve.ts`). So they show what the API answers, plural forms
included, with no copy of the rules. If the committed data is older than the sets, the filter or
`deny.json`, they print a warning naming the words that differ; run `build-data`.

**Downloads,** cached in `out/` (gitignored):
- the word list, by pinned revision and SHA-256;
- Lucide's metadata (§2).

**Dependencies:** the Iconify and upstream packages are dev dependencies of `scripts/icons`.
Nothing from them reaches the extension. The API gets only the built JSON.

## 8. The review (`pnpm --filter icons review`, `scripts/icons/review/deny.json`)
**What the page shows:**
- **Every list word icons would draw after the automatic filter:** 427 today, including the 8
  that beat rule 5. Each word has its icons in the order the API tries them, as AutoSketch would
  draw them (polylines at about the game's line width), next to the original: the word's own name
  in each set, then each plural form in each set (tagged "plural: <name>"). An icon another
  rejected word's key serves is left out.
- **"Used" (green):** the first icon not rejected, which is what the API serves for the word
  (*T8.12*). Under each word, the icons the filter dropped, and why.
- **Live counts:** at the top, the words still drawn, the rejects, and the list coverage with the
  current rejects (Quick, Draw! included) and the chance that 1 of 3 offered words is drawable.
- **Find and Show:** a search box, and a filter for words still drawn, or rejected or without an
  icon.
- **"Dropped by the automatic filter"** (collapsed, view only): the 65 words the filter emptied,
  with their icons and reasons, and per set the candidates each symbolic category removed.

**Deciding:**
- **Click an icon** to reject it. That rejects the icon itself, for every word that uses it, and
  the next one in line takes over. Click again to restore it.
- **Reject word** gives the word no icon at all. A word that beats rule 5 then goes back to rule
  5.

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
    SHA-256 of its written form (`denyRevision`).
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
- **`words`:** normalized words (spec 04 §3) that get no icon. Served as `deniedWords` (§4).
- **`icons`:** `<set>:<icon>` (the real icon name, after Iconify aliases) never used for any word.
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

## 9. Tests
**122 tests** in `scripts/icons/src/*.test.ts` *(84 before T8.8, 116 before T8.12)*:
- **Flattening and conversion:**
  - every path command, including arcs;
  - body parsing: inheritance, transforms, hidden shapes, refused features;
  - scaling, simplification and each limit.
- **Sets and matching:** licence and brand rules, clean names and aliases, plural matching.
- **The filter:**
  - all-categories semantics, per-set lists;
  - the lettering rules and list;
  - sets without metadata.
- **Upstream metadata:**
  - the tar reader (ustar prefix, pax and GNU long names, checksums);
  - Lucide extraction and hashing;
  - installed versions equal the Iconify packages'.
- **The deny list:** parsing, normalization, the written form, read and write, the committed file,
  the revision.
- **Analysis** *(T8.12: through `resolveWord`)*: what ships, falling through to the next set and
  then to a plural form, rejected icons and words and another word's denied key, icon-drawn words
  and rule 5, the agreement check against the built data, the icon options and their order.
- **Shipped data** *(T8.12)*: the API's `WordData` from the committed files; a key with no bucket
  is refused.
- **The review page:** words, dropped words, coverage counts, escaping and embedded JSON; the
  merge rules it embeds, run as the page runs them (a stale page's changes applied to the newer
  list, drafts old and new).
- **The review server:** serving, saving, refusing other hosts and origins, bad bodies, sizes,
  paths and methods; the ETag, a save without `If-Match`, a stale save, two saves at once.
- **The build** *(T8.8)*: set order and fallback past an unconvertible, filtered or rejected
  icon; per-set counts; buckets by first character; denied words' keys (phrases hyphenated);
  licence refusal; deny and lettering typos; the drawing check; the index's fields; determinism
  (the same bytes, `generatedAt` kept); a rewrite when only `deniedWords` or a set's metadata
  changes; stale buckets deleted, `NOTICE.txt` kept.
- **The committed data** *(T8.8)*: only the expected files; the sets in order; the `dataHash`;
  keys sorted, well formed, each in its bucket; nothing rejected or lettered served;
  `deniedWords` equal to `deny.json`'s words; every drawing in the format. It doesn't rebuild
  (Lucide's metadata comes from the network), so a `deny.json` change without a rebuild fails it.
- **The hardening** *(T8.8)*: numbers too large, unreadable and percentage opacities, non-finite
  coordinates, a 300,000-point shape.
- **In a browser** (2026-12-23, Playwright, not in CI): two tabs on the same list; the second
  tab's export is refused and merged, then saved with both rejects; a draft is restored on top of
  the file.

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
  `deniedWords` ("ring" none, "rings" still), rule 5 for a denied word.
- `apps/api/test/icons.test.ts`: an icon answer, field by field; `all=1`; Quick, Draw! first;
  the 8 conflicts; rule 5 without an icon; `deniedWords`; Combination words; v1.0's response
  check on icon answers; every served key drawn, with `/resolve` agreeing; `loadIcon`.
- Health's icon fields; the contract test's icon example.
- The extension: an icon word drawn, `source` icons.

**T8.10's tests** (2026-12-23): `src/notice.test.ts`: parsing, each refusal (no section, no
source, another version, an edited text, a wrong hash), the build stopping, and the committed file
against the packages and the pin. The popup: the About line and link, and `ICON_CREDITS` equal to
the index's `sets`.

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

## 10. Later
- An allow list for good icons in dropped categories (stopwatch, search, pray…), if the review
  wants them back.
- More sets (§1).
- Skeletonizing fill-based icons into single lines.
- Aliases to icons ("trash can" → `lucide:trash`), so missed words (spec 07 §7) can be fixed with
  an icon. Today aliases point only to Quick, Draw! categories.
