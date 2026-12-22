# Spec 08 — Icon source: line drawings from open icon sets

*Status: draft for review, 2026-12-22 (M8, v1.1). The pipeline's first cut (the T8.1 spike in
`scripts/icons/`) exists. Nothing here is served yet.*

Quick, Draw! covers 381 of skribbl.io's 3,689 English words (10.3%). Outline icon sets name
thousands of everyday things, and their icons are already line drawings. This spec turns them into
drawings in the same format as Quick, Draw!'s and serves them for words Quick, Draw! doesn't have.
Numbers here come from `docs/reports/coverage-m8.md`.

## Decisions for review
1. **Per-set npm packages, not `@iconify/json`.**
   - The pipeline uses `@iconify-json/tabler`, `@iconify-json/lucide` and `@iconify-json/ph`. These
     have the same files, from the same publisher (Iconify), as `@iconify/json`.
   - `@iconify/json` holds all 313 sets: about **850 MB** unpacked, installed by every
     `pnpm install` of this repo. The per-set packages are about 17 MB for the four sets checked.
   - Each package is pinned in the lockfile, so a set's version changes only on purpose.
   - The code reads the same `icons.json`, `info.json` and `metadata.json` either way. `--dir` reads
     sets unpacked from `@iconify/json` instead.
2. **Rule 5 moves after icons** (§2): Quick, Draw! rules 1–4 → icons → Quick, Draw! rule 5
   (partial).
   - The request said "Quick, Draw! → aliases → icons". Taken literally, the partial rule (the last
     word of a phrase) would still win over an exact icon for 10 list words (8 with the shipped sets),
     e.g. Christmas tree →
     tree, steering wheel → wheel, hard hat → hat.
   - By eye, the icon is better in 9 of the 10; swimming pool is a tie.
   - Going back to the literal order is one line in the resolver.
3. **Material Symbols is checked but not shipped.**
   - Its licence (Apache-2.0) passes, and the pipeline handles it.
   - It is the last set, so it would only draw words no other set has. In the preview, none of the
     8 such words was good (5 bad, 3 borderline). Its icons are filled shapes, so they trace as
     double lines.
   - Without it: 865 drawable words (23.4%), not 982 (26.6%). Adding it back is one line in the
     set list.
4. **One drawing per word**, from the first set that has the word (Tabler → Lucide → Phosphor).
   - The alternative was one drawing per set. The extension picks at random among a word's
     drawings (spec 03 §6), so a weaker fill-traced Phosphor icon would be picked as often as the
     Tabler one.
5. **Fill-based icons are traced as outlines.** Phosphor draws each line as a filled shape, so its
   trace is the shape's edge: two parallel lines instead of one.
   - In the preview most stay recognizable (the yellow cards).
   - Making them single lines (skeletonizing) is a v2 idea.
6. **Curated deny lists, applied when the data is built** (§8). The API serves only reviewed data
   and needs no new runtime rule.
7. **Every clean name is served**, about 8,000 words, not only words on the list, so custom words
   work too. Only the words on the list are reviewed by eye.

## 1. Sets and licences
**Criteria for a set:**
- **Permissive licence.** Its `info.json` `license.spdx` must be on the allowlist: `MIT`, `ISC`,
  `Apache-2.0`, `CC-BY-4.0` or `CC0-1.0`.
  - The check runs on every build, from the installed package's own metadata (`refuseSet` in
    `scripts/icons/src/sets.ts`). A set without an SPDX id, or with another one, stops the build.
- **Outline style.** Line icons, not filled glyphs.
- **Not a logo set.** A set whose Iconify `category` is "Logos" stops the build.
- **One colour.** A set with `palette: true` (multicolour) stops the build.

**Checked 2026-12-22**, from each package's `info.json`:

| Set (prefix) | Package | Set version | Licence (SPDX) | Author | Geometry | Shipped |
|---|---|---|---|---|---|---|
| Tabler Icons (`tabler`) | `@iconify-json/tabler@1.2.53` | 3.60.0 | MIT | Paweł Kuna | strokes (centerlines) | yes, 1st |
| Lucide (`lucide`) | `@iconify-json/lucide@1.2.168` | — | ISC | Lucide Contributors | strokes | yes, 2nd |
| Phosphor (`ph`) | `@iconify-json/ph@1.2.2` | 2.1.1 | MIT | Phosphor Icons | filled shapes | yes, 3rd |
| Material Symbols (`material-symbols`) | `@iconify-json/material-symbols@1.2.103` | — | Apache-2.0 | Google | filled shapes | no (decision 3) |

Also compared for the report only, not proposed: Iconoir (MIT), IconPark Outline (Apache-2.0) and
Hugeicons (MIT).
- They would add 50, 121 and 125 words.
- Hugeicons' free set has many near-duplicate variants, and IconPark's outline style is close to
  Lucide's.
- Worth a look later; each is one line in `SETS` after a review like §8's.

**Styles within a set:**
- Tabler: the plain name is the outline. `-filled` variants are never used.
- Lucide: one style.
- Phosphor: the plain name is "regular". `-thin`, `-light`, `-bold`, `-fill` and `-duotone` are
  never used.
- Material Symbols: `-outline` first, then the plain name, which is the filled style.
  `-rounded` and `-sharp` are never used.

## 2. Matching words to icons
### Clean names (`buildCleanIndex`, `scripts/icons/src/sets.ts`)
A set's **clean names** are its icon names without the style suffix: the suffixes from its
`metadata.json`, plus Tabler's `filled`. A clean name is kept only if all of these hold:
- the chosen style exists for it;
- the icon isn't `hidden`. Iconify keeps deprecated icons as hidden; Lucide's brand logos are
  hidden icons;
- it isn't a brand:
  - no `brand-` prefix (Tabler, 430 icons);
  - no `-logo` suffix (Phosphor, 78);
  - not in a category named Brand, Brands, Logo or Logos in the set's metadata;
- if it is an Iconify alias, the alias isn't hidden and has no rotate or flip. Alias chains are
  followed to the real icon.

**Only whole names match.** A word matches the icon whose clean name is exactly the word, never a
longer name:
- "bell" matches `bell`, never `bell-off`, `bell-ringing` or `bell-filled`;
- "car" never matches `car-crash`.

This is what keeps out modifier names; no list of modifiers is needed.

Clean names in the four sets: Tabler 5,423, Lucide 2,441, Phosphor 1,440, Material Symbols 4,059.
The three shipped sets give 7,975 distinct names, of which **7,974** are served (§3).

### Word → icon key (`iconKey`, `findIcon` in `scripts/icons/src/match.ts`; moves to `packages/shared` in T8.9)
1. **Key:** `normalizeWord(word)` (spec 04 §3), then spaces become hyphens. "Fire extinguisher" →
   `fire-extinguisher`.
2. **Tried in order:** the key, the key minus a final `s`, minus a final `es`, plus `s`. The first
   one that names an icon wins. "boots" → `boot`; "beans" → `bean`.
   - Run together ("fastfood" ↔ "fast-food") is not tried. It would add 4 list words (fast food,
     jet ski, jet pack, Pac-Man), and Pac-Man is a brand.

### Resolution order (`resolveWord`, `packages/shared/src/words/resolve.ts`, T8.9)
1. The Combination rule: a word with `+` matches nothing (spec 07 §6).
2. The alias file's deny list (spec 04 §3) stops the **Quick, Draw!** rules for the word. Icons are
   still tried: the deny list exists for wrong partial matches.
3. Quick, Draw! rules 1–4: exact, alias, plural, run together.
4. **Icons** (above), using the served icon keys (§4), so a denied or unconvertible icon is never
   matched.
5. Quick, Draw! rule 5: partial, the last word of a 2–3 word phrase.
6. No match.

`resolveCategory` stays as it is, with its tests, and `resolveWord` calls it. Its result:
- `{ source: "quickdraw", category, via }`;
- `{ source: "icons", key, via: "icon" }`;
- or `null`.

On the word list this gives 865 drawable words: 325 from Quick, Draw! rules 1–4, 492 from icons
(8 of them words that rule 5 would otherwise take) and 48 from rule 5. See the report.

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
  the 7,975 names in the shipped sets is refused: `tabler:file-isr` uses `<defs>`.

**2. Flatten paths to polylines** (`svg-path.ts`, `flattenPath`):
- **Commands:** every path command, absolute and relative: M, L, H, V, C, S, Q, T, A, Z. Extra
  pairs after M are lines.
- **Z** closes the subpath back to its start.
- **Curves** are cut into segments about `step` long, measured along the control polygon: at least
  1 and at most 128 segments.
- **Arcs** are converted from endpoints to a center (SVG 1.1 §F.6.5), with radii scaled up when too
  small (§F.6.6). A zero radius makes a line; an arc ending where it starts is dropped.
- **Step:** the icon's larger side ÷ 128, so about 2 units of the 256 box. That is just under
  simplification's ε of 2, so the shape is kept.
- **Circles and ellipses** become 8–128 points, starting at the top.
- Bad path data throws. The icon is skipped, as for refused elements.

**3. Make a drawing** (`to-drawing.ts`, `toDrawing`). This is the same format and limits as the
Quick, Draw! pipeline (spec 04 §2):
- **Scale:** the strokes' bounding box is scaled so its larger side is **255**, placed at the top
  left (0, 0), and rounded to integers. So it is the same as Quick, Draw!'s simplified data.
  Consecutive duplicate points are dropped; a stroke that shrinks to one point stays, as a dot.
- **Simplify:** RDP with ε 2 (`rdpSimplify` from `packages/shared`). If the drawing is over 400
  points, try ε 3, then ε 4.
- **Limits:** **1–25 strokes** and **2–400 points**, or the icon is skipped. No icon in the
  shipped sets is over a limit; one in Material Symbols is (`face-5`, 34 strokes).
- **Measured** over every clean name of the four sets: points median 34, p90 70, max 224; strokes median 4, p90 7,
  max 24.

**How fill-based icons trace:**
- Phosphor's regular icons are filled shapes whose edges run around each line, so the drawing
  outlines every line: a "tube".
- The drawing records nothing about this. The preview marks such cards yellow so a reviewer can
  judge them.
- In-game the brush is about 5.6 units of the 256 box at the default size (spec 03), so the two
  edges of a thin tube merge, and a thick one reads as an outlined shape.

## 4. Data files (`apps/api/public/data/icons/`, written by `pnpm --filter icons build-data`)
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
  "keys": ["a-b", "abacus", "accessible", "…"] }
```
- **`keys`:** every served key, sorted; about 120 KB. The API bundles this file, so it can resolve
  words without reading a bucket.
- **`dataHash` and `generatedAt`:** as for Quick, Draw!'s `index.json`. The hash covers the bucket
  files' bytes, in bucket order.

**`<c>.json`**, one per first character of the key (`a`–`z`, `0`–`9`); 29 files. Type
`IconBucket`:
```json
{ "icons": {
  "lock": { "set": "tabler", "icon": "lock", "strokes": [[[..],[..]]] }
} }
```
- **Drawing id:** `<set>:<icon>`, e.g. `tabler:lock`.
- **Size:** about **2.5 MB** in all. The largest bucket is `c`, 391 KB; the others are under
  290 KB. With Material Symbols it would be 4.2 MB.

**Deterministic:** the same packages and deny list give the same bytes. So a rebuild without
changes leaves `git status` clean, as for Quick, Draw!.

**One file per word** (11,000 small files) was rejected: it is slow to commit and to deploy, and
there is nothing to gain. A request reads one bucket once per server instance.

## 5. API changes
### `GET /api/v1/drawing` (spec 04 §4)
- **Every match** gains `source: "quickdraw" | "icons"`.
- **Icon matches** look like this:
  ```json
  { "matched": true, "word": "lock", "category": "icons:lock", "via": "icon", "source": "icons",
    "drawings": [ { "id": "tabler:lock", "strokes": [[[..],[..]]], "width": 256, "height": 256 } ],
    "attribution": "Tabler Icons by Paweł Kuna, MIT",
    "set": { "prefix": "tabler", "name": "Tabler Icons", "author": "Paweł Kuna",
             "licence": "MIT", "licenceUrl": "https://github.com/tabler/tabler-icons/blob/master/LICENSE" } }
  ```
  - **`category`** is `icons:<key>`. The prefix keeps icon words apart from Quick, Draw! category
    names in the extension's per-category cache, since no category has a `:`.
  - **`via`** gains `"icon"` (`MatchVia`).
  - **`attribution`** stays a string at the top level, so v1.0 clients keep working. For icons it
    is the set's attribution.
  - **`set`** is the per-set attribution, for icons only.
  - Without `all=1`, `drawing` holds the one drawing.
- **v1.0 copies** of the extension check only that these fields are strings and that the drawings
  have strokes. They draw icon words without an update.
- **The drawing route** now also reads `public/data/icons/*.json`: `next.config.ts` adds the folder
  to the route's `outputFileTracingIncludes`.
- **Cache headers:** unchanged.

### `GET /api/v1/resolve` (spec 07 §5)
The same `resolveWord`, so `source` is `"icons"` for icon words.

### `GET /api/health`
Gains `icons` (the number of keys), `iconsVersion` and `iconsHash` from the icon `index.json`.

### `GET /api/v1/categories`
Unchanged: it lists Quick, Draw! categories and alias keys.

## 6. Attribution and licences
The icon licences ask for their copyright and permission notice to go with copies of the work. The
traced drawings are derived from the icons, so:
- **`apps/api/public/data/icons/NOTICE.txt`** holds each shipped set's licence text, with its
  copyright line.
  - The texts are taken from each set's `licenceUrl`, at the tag matching its version, and
    committed. Don't write them from memory.
  - It is served as a static file at `/data/icons/NOTICE.txt`.
  - The pipeline refuses to build if a shipped set has no section in it.
- **Popup About** (spec 05 §2): a second line under Quick, Draw!'s:
  > Icons: Tabler Icons (MIT), Lucide (ISC), Phosphor (MIT). Licences
  - "Licences" links to the NOTICE file on the API.
  - Each set name links to its project.
  - The list comes from a constant in the extension, and a test checks it against the icon
    `index.json`'s `sets`.
- **README credits:** the same sets and licences, and a link to NOTICE.txt.
- **/privacy:** no change for icons.
- **Store listing:** the long description says "and open icon sets".

## 7. The pipeline (`scripts/icons`, package `@autosketch/icons`)
| Command | What it does |
|---|---|
| `pnpm --filter icons build-data` | Writes `apps/api/public/data/icons/` (§4). Checks licences (§1), applies the deny lists (§8) and prints what it skipped and why. *(T8.8)* |
| `pnpm --filter icons coverage` | The report's numbers: the word list against Quick, Draw! and each set. Writes `out/coverage.json`. `--extra=<prefixes> --extra-dir=<dir>` compares more sets. *(spike)* |
| `pnpm --filter icons preview` | `out/preview.html`: list words that only icons draw, as drawings next to the original icons. `--count=30 --seed=8`, or `--words=a,b`. `--all` shows every one, for the review in §8. *(spike; `--all` in T8.8)* |

**Word list:** downloaded from its pinned revision and checked against its SHA-256 (the report
names it), then kept in `out/` (gitignored). It has no licence, so it isn't committed.

**Dependencies:** the per-set packages are dev dependencies of `scripts/icons`. Nothing from them
reaches the extension. The API gets only the built JSON.

## 8. Review and deny lists (`scripts/icons/data/deny.json`, T8.8)
```json
{ "words": ["virtual reality", "background"],
  "icons": ["tabler:mars", "lucide:coins"] }
```
- **`words`:** a normalized word that must not get an icon; its key isn't served. For words whose
  icon is a symbol rather than a picture of the word ("background", "network", "north").
- **`icons`:** one `set:name` that must not be used; the next set's icon for the word is used
  instead, if any. For icons that are wrong only in one set.

Both are written in normalized form and checked by a test: each word is a key some set would
serve, and each icon exists.

**Found in the spike** (the report lists them):
- **Planets are astrology or gender signs** in Tabler and Lucide (Mars, Venus, Jupiter reads as
  "24"): deny.
- **Letters and digits:** `ph:virtual-reality` draws "VR"; `lucide:coins` has a "1". Icons with
  lettering get denied.
- **Brands that slipped through:** `material-symbols:android`. `tabler:olympics` is a protected
  emblem.
- **Wrong sense:** `tabler:steam`.
- **To flag but keep:** Lego (a brick, not the logo) and Bitcoin (the ₿ sign).

**The review (T8.8):**
- `preview --all` shows the 484 words only icons draw.
- Each is marked good, borderline or bad.
- Bad words and icons go to the deny list; borderline ones stay unless they read as something
  else.
- The decisions go in T8.8's notes, so the next review can start from them.

## 9. Tests
**Spike, 34 tests** in `scripts/icons/src/*.test.ts`:
- every path command, including relative ones, implicit lines, Z and the arc conversion;
- body parsing: inheritance, transforms, hidden shapes, refused features;
- scaling, simplification and each limit;
- licence and brand rules, clean names and aliases;
- plural matching;
- the at-least-one formula.

**To add in T8.8 and T8.9:**
- the bucket writer and determinism (two builds, same bytes);
- the deny lists;
- `resolveWord` for each step of §2's order, including the 10 conflicts;
- the API's icon responses and `set`;
- health;
- the About list against `index.json`.

**Mutation checks** (as in T6.4) on the path flattener, the limits and the resolution order. These
weren't done for the spike.

## 10. Later
- More sets (§1).
- Skeletonizing fill-based icons into single lines.
- Aliases to icons ("trash can" → `tabler:trash`), so missed words (spec 07 §7) can be fixed with
  an icon. Today aliases point only to Quick, Draw! categories.
- Using agreement between sets (a word two sets draw) as a quality signal. In the preview, 8 of
  10 such words were good, against 7 of 20 for words only one set has.
