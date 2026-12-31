# Spec 04 — Data pipeline and API

*v1.1 (M8, drafted 2026-12-22):*
- `GET /api/v1/resolve` and the Combination rule: spec 07 §5–6, now in §3 and §4 here (T8.2,
  T8.3).
- The icon source: its data and pipeline are in spec 08. The resolution order with icons and the
  responses' `source` and `set` fields are in §3 and §4 here since T8.9 (2026-12-23).

*v1.3 (M10, planned):* `GET /api/v1/selectors` (spec 10 §1), `POST` and `GET /api/v1/report` with the
environment variable `REPORTS_SECRET` (spec 10 §6–7), and new texts for `/privacy` (spec 09 §8, spec 10
§8). The tracing of images happens in the browser; the API has no part in it.

*M11 (2026-12-27):* `scene=1` on `/api/v1/drawing`, for a word's scene recipes (§4; the data: spec 11 §11), and
the scenes' hash in `/api/health`. Rude doodles are taken out of the Quick, Draw! data after a review by eye
(§2a).

## 1. Data source
Google Quick, Draw! dataset, simplified ndjson (one file per category, 345 categories):
`https://storage.googleapis.com/quickdraw_dataset/full/simplified/<category>.ndjson`
`<category>` is the name exactly as in `categories.txt`, URL-encoded with `encodeURIComponent`
(spaces → `%20`; `+` returns 404), e.g. `The%20Eiffel%20Tower.ndjson`. Files are about 50–135 MB each
(`cat` ≈ 77 MB). The server supports HTTP range requests.
Each line: `{ word, countrycode, timestamp, recognized, key_id, drawing }`:
- `word`: string, the category name exactly as in `categories.txt` (case and spaces kept).
- `countrycode`: string (e.g. `"VE"`). `timestamp`: string (`"2017-03-02 23:25:10.07453 UTC"`).
- `recognized`: boolean. `key_id`: string of digits (keep it a string).
- `drawing`: array of strokes, each `[xs, ys]` with equal lengths; integer coordinates 0..255.
  The simplified format scales each drawing so its larger side is ~255 (249–255 in samples).
License CC BY 4.0, Google Creative Lab — attribution required.
Category list: `https://raw.githubusercontent.com/googlecreativelab/quickdraw-dataset/master/categories.txt`
(345 names, one per line, LF, no duplicates; a few contain capitals or hyphens, e.g. `The Eiffel Tower`,
`teddy-bear`, `t-shirt`). A copy is committed at `scripts/quickdraw/categories.txt`.
(Both URLs verified 2026-12-18, T1.1.)

## 2. Offline pipeline — `scripts/quickdraw/build-data.ts`
*Icon data (v1.1):* `public/data/icons/` comes from another pipeline, `scripts/icons`
(`pnpm --filter icons build-data`). Its sets, filter, review and files are in spec 08 §1–4 and
§7–8. *(T8.8, 2026-12-23)*

For each category:
1. Stream the ndjson (files are about 50–135 MB; never load a whole file into memory).
2. Keep a line only if: `recognized === true`; **1–25 strokes**; **2–400 total points** (bounds inclusive).
   One-stroke drawings are allowed: most circles, lines and zigzags are drawn in one stroke (89% of a
   `circle` sample). (No bounding-box size rule: the simplified format already scales every drawing to
   ~255 px, §1.) Lines that aren't valid JSON or don't match §1 are skipped and counted as invalid.
3. Stop after 3,000 candidates (lines that passed step 2) by **aborting the HTTP request itself**
   (`AbortController` on `fetch`), so the rest of the file is never downloaded. Log per category: the
   bytes read, and the **filter rejection rate** = recognized lines outside the step 2 size limits ÷
   recognized lines scanned (measured over the part of the file read). After all categories,
   `build-data` prints the categories whose rejection rate is above **50%**.
4. Score each candidate **relative to its own category**, using that category's candidates:
   - `medS`, `IQR_S`: median and interquartile range (Q3 − Q1) of the candidates' stroke counts;
     `medP`, `IQR_P`: the same for their point counts. Quartiles by linear interpolation between the
     closest ranks (numpy's default). Each IQR is floored at **1** so it can never divide by zero.
   - `score = 1 − mean(|strokes − medS| / IQR_S, |points − medP| / IQR_P)`, clamped to [0, 1]:
     1 for a drawing at both medians, 0 once it is on average one IQR or more away.
   - The step 2 limits are filters only; they play no part in the score.
5. Choose the **30** drawings the category keeps (`scripts/quickdraw/src/select.ts`):
   - **Eligible** = candidates with score ≥ **0.5**.
   - If at least 30 are eligible: group the eligible candidates by stroke count and split the 30
     slots between the groups **in proportion to each group's eligible count**, at least 1 per group:
     - *Minimum:* a group whose share (30 × its count ÷ eligible total) is below 1 gets exactly 1
       slot. The other groups share the remaining slots in proportion to their counts; repeat until
       every remaining share is ≥ 1. The size filter (step 2) allows at most 25 stroke counts, so
       there are never more groups than slots.
     - *Rounding:* the **largest-remainder method**. Each remaining group gets the whole part of its
       share; the slots left over go one each to the largest fractional parts (ties: the larger
       group, then the fewer strokes). The slots total exactly 30, and no group gets more slots than
       it has eligible drawings.
     - *Example:* eligible counts 30 / 450 / 20 give shares 1.8 / 27 / 1.2 and slots 2 / 27 / 1, so
       a group holding 90% of the eligible drawings gets 27 of the 30 slots.
     - *Pick:* seed an RNG with the category name (mulberry32, seed = 32-bit FNV-1a hash of the
       name's UTF-8 bytes). Shuffle each group (Fisher–Yates, groups taken in ascending stroke count)
       and take its first N, where N is its slot count.
   - If fewer than 30 are eligible: fall back to the top 30 by score (equal scores keep file order).
   - Deterministic: the same category and candidates always give the same 30. No `Math.random`.
   - **Then the rejected ones are left out** (§2a). Nothing takes their place, so a file has up to 30
     drawings: 28 for `baseball bat` and `cannon`, 29 for `bottlecap` and `castle` today.
6. Write `apps/api/public/data/<slug>.json`:
   `{ category, attribution, drawings: [{ id: key_id, strokes }] }` (slug = lowercase, spaces → `-`;
   all 345 slugs are unique and match `[a-z0-9-]`). `attribution` is
   `"Quick, Draw! by Google Creative Lab, CC BY 4.0"`; `drawings` are the chosen ones in ascending
   stroke count. Compact JSON. A category with no drawings is a failure and gets no file.
7. Write `apps/api/public/data/index.json`:
   `{ version, dataHash, generatedAt, categories: [{ name, slug }] }`.
   - `version`: the integer format version of these files (currently **1**). Bump it when their
     shape changes, including the slug rule, which `dataHash` does not see.
   - `dataHash`: SHA-256 of the category files' bytes, concatenated in `categories` order, as its
     first **16 hex characters**. It changes when any category's data, or the set of categories,
     changes.
   - `categories`: every category that has a data file, in `categories.txt` order.
   - `generatedAt`: ISO 8601 time the index was last rewritten.
   At the end of every run (including runs that skip or fail some categories), index.json is
   rewritten **only if its `version` or `dataHash` differs** from the existing file's (or there is
   no readable file). A run that changes no data leaves it untouched, so `generatedAt` says when
   the data last changed. (Types: `CategoryData`, `DataIndex` in `packages/shared`.)

Run locally with `pnpm --filter quickdraw build-data` (all categories); output is committed.
Options: `--only=cat,dog` to build some categories, `--concurrency=N` parallel downloads (default 4),
`--force` to rebuild categories that already have a file.
- **Resumable:** a category whose `<slug>.json` exists is skipped unless `--force`. Files are written
  to a temporary file and renamed into place, so an interrupted run never leaves a partial file.
- **Retries:** a download that throws, returns an HTTP error, or stalls (no data for 30 s) is retried
  up to 3 times with backoff (2 s, 4 s, 8 s). After that the category is marked failed and the
  build goes on. Failures are listed at the end and the exit code is 1; rerunning retries just them.
- At the end it prints: categories written / skipped / failed, MB downloaded, wall time, output
  size, the 5 largest files, categories with fewer than 30 drawings, the rejected doodles that it took
  out, and the step 3 rejection summary.

### 2a. Rude doodles (`scripts/quickdraw/review/rejected-doodles.json`)
*(The user, 2026-12-25.)* Anybody could draw for Quick, Draw!, and `recognized` only means that the game
guessed the word. Some doodles are rude all the same, and no filter of §2 can tell. So a person looks.

**The list** has one entry for each rejected doodle, `<category>/<key_id>`:

```json
{
  "version": 1,
  "doodles": [
    "castle/6516894460805120"
  ]
}
```
- **`build-data` honours it** for every category, also for one that it would skip: it takes the doodle out
  of the file that is there, without downloading anything, and `index.json` gets a new `dataHash`.
- **So nothing can draw it:** no word that uses the category, not as an outline, and not in a scene (spec 11
  makes its recipes from the same files).
- **No other doodle takes its place.** It would be one that nobody has looked at.
- **A category can't lose all of its doodles:** `build-data` leaves its file alone and lists it as failed. To
  have a word draw nothing, reject the word (spec 08 §8).
- **Only the user takes an entry off.** Then `build-data --only=castle --force` brings the doodle back.
- **A test** checks that no data file has a doodle of the list.
- **If `scripts/recipes/data/drawings.json` names it** (spec 11 §8b), a test there fails and says which
  entry has to go.

**The review page:** `pnpm --filter quickdraw review` serves it on 127.0.0.1:3202, and
`pnpm --filter quickdraw doodles` writes it to `scripts/quickdraw/out/doodles.html` (gitignored).
- **It shows all doodles that we ship of the 50 categories most prone to rude ones** (`src/prone.ts`), each
  category with the reason why it is there. `--only=face,fan` shows others.
- **How the 50 were chosen** *(2026-12-25)*: from small pictures of all 10,350 doodles, by the shape that the
  word asks for, by what it shows, and by where a rude one had been found. In the other 295 none was seen at
  that size, which is no proof that there is none.
- **An orange corner** marks the 25 that looked doubtful. That is only a hint: nothing is rejected until the
  user clicks it.
- **Click to reject, click again to undo, Export.** Saving is the icon review's, by the same code (spec 08 §8).
- **After an export:** `build-data`, then `pnpm --filter recipes categories` and `colours`, since a word's
  recipes by rule are for its first doodles (spec 11 §8b).

## 3. Word resolution — `packages/shared/src/words/`
`normalizeWord(s)` (`normalize.ts`): remove diacritics (NFKD, then drop combining marks; NFKD also
folds compatibility forms such as full-width letters), lowercase, strip punctuation except spaces and
hyphens (everything but letters, digits, whitespace and `-` of any script), collapse whitespace, trim.

`resolveCategory(word, categories, aliases)` (`resolve.ts`) compares **normalized** forms throughout
and returns the category name as given in `categories` (e.g. `"The Eiffel Tower"`).
First, a word on the alias file's **deny list**, or the plural of one (the word minus a final `s` or
`es` is denied, e.g. "sea lions"), returns `null` at once, whatever a rule below would give.
Otherwise it tries, in order:
1. Exact category match.
2. Alias table (skribbl word → category), e.g. `"fire truck" → "firetruck"`,
   `"eiffel tower" → "The Eiffel Tower"`, `"mona lisa" → "The Mona Lisa"`, `"bunny" → "rabbit"`.
3. Singular/plural: the word minus a final `s`, minus a final `es`, or plus `s` (tried in that
   order) is a category or an **alias key** (for each form, a category first). So "bikes" → bike →
   "bicycle" and "kittens" → kitten → "cat". `via` is `"plural"` either way.
4. Without spaces/hyphens ("ice cream" ↔ "icecream", "teddy bear" ↔ "teddy-bear"). Categories only.
5. Partial: for a phrase of **2–3 words** (split on spaces only, so "spider-man" is one word), if the
   phrase's **last word** is a category by itself, use it (e.g. "green apple" → "apple",
   "polar bear" → "bear"). Earlier words are never used: in English compounds the last word is
   usually the head, and matching an earlier one was mostly wrong ("cow boy" → "cow", "cat food" →
   "cat"). Exact multi-word categories like "police car" and "hot dog" are caught by rule 1 first;
   "small police car" → "car".
6. No match → `null`.
Returns `{ category, via: "exact" | "alias" | "plural" | "compact" | "partial" }` (`QuickDrawVia`).

What a word is compared with is normalized once for a category list and an alias table, not for every
word *(since 2026-12-24; a word takes about 0.01 ms instead of 0.4)*. So neither may be changed after
the first call.

**With icons: `resolveWord(word, data)`** *(v1.1, T8.9, 2026-12-23; spec 08 §2)*, in `resolve.ts`,
is what both word routes use. `data` is the categories, the alias table, the icon index's keys, the
rejected words (its `deniedWords`) and the Combination joiner. In order:
1. A word containing the joiner (`+`) matches nothing (below).
2. **A rejected word matches nothing, and neither does its plural** *(v1.2, T9.6)*: no Quick, Draw!
   rule, icon or alias, whatever could draw it now or after a new set is added. The review decides
   which words these are (spec 08 §8). `rejectForms(word)` lists the words whose reject stops a
   word: itself, and each one it can be the plural of, normalized: minus `s`, minus `es`,
   `-ies` → `-y`, `-ves` → `-f`, `-ives` → `-ife`. So "ring" stops "Rings" too. A hyphen counts
   as a space: the word list has both "Machu Picchu" and "Machu-Picchu".
   - Three words look like plurals but aren't, and stay: "news" (of "new"), "shorts" ("short") and
     "clothes" ("cloth").
   - Not stopped: the singular of a rejected plural, a longer phrase that ends in the word, and an
     irregular plural ("mice").
   - *Before, a rejected word lost only its icons and aliases, and its plural nothing: "ring" was
     rejected and "rings" would still have been drawn.*
3. `resolveCategory`'s own deny list stops the Quick, Draw! rules only; icons are still tried.
4. Quick, Draw! rules 1–4.
5. **Icons:** `iconKey(word)` is the normalized word with spaces → hyphens ("Fire extinguisher" →
   `fire-extinguisher`). `iconKeyForms` tries it, minus `s`, minus `es`, plus `s`; the first
   served key wins. Only whole keys match.
6. **Icon aliases** *(v1.2, T9.5)*: the alias file's `icons` maps a word to a served key
   ("garbage" → `trash`). The word is looked up, then its singular or plural, as in rule 3. A target
   that isn't served is ignored. They come before rule 5, so an alias also puts right what rule 5
   draws badly: "London Eye" → `ferris-wheel`, not "eye".
7. Quick, Draw! rule 5 (partial). Icons come first: "cable car" is `lucide:cable-car`, not "car".
8. `null`.

Returns `{ source: "quickdraw", category, via }`, `{ source: "icons", key, keys, via: "icon" |
"icon-alias" }` or `null`. *(v1.2)* `keys` are all the served keys the word's drawings come from,
`key` first: for a match by name, each of its forms that is served ("heart" → `heart`, `hearts`);
for an alias, its target alone. The icon pipeline (`scripts/icons/src/match.ts`) uses the same
`iconKey` and `iconKeyForms`.

**Combination words** *(v1.1, T8.2, 2026-12-23)*: `/api/v1/drawing` answers `no-category` for any
`word` that contains `+`, checked on the word as sent, before `resolveCategory` (normalizing would
drop the `+`). Since T8.9 this is step 1 of `resolveWord`, so it covers icons too. skribbl.io joins a Combination-mode word's parts with `+` (spec 02 §2), and
`resolveCategory` would match the joined word wrongly: "eye+baseball bat" → "bat" by rule 5. v1.1
sends each part on its own (spec 07 §6), so a rejected word isn't drawn as a part either; the rule
protects v1.0 copies. `resolveCategory` itself is unchanged. The constant is `COMBINATION_JOINER` in `apps/api/lib/words.ts`, matching the
extension's in `selectors.ts`.

**Alias file** `apps/api/data/aliases.json` (type `AliasTable` in `packages/shared`):
`{ "aliases": { "<word>": "<category>" }, "icons": { "<word>": "<icon key>" }, "deny": ["<word>"] }`.
Keys and deny entries are written in normalized form. Each alias target must be a category, and no alias key may itself be a category
(rule 1 would win). The deny list is for words a rule would match wrongly, mostly rule 5 (e.g.
`"dog house"` → `"house"`, `"sea lion"` → `"lion"`). It blocks the whole word and its plural,
not longer phrases: "big dog house" still → "house". A deny entry must not be a category or an
alias, and must be a word some rule would otherwise match.
*(v1.2)* `icons`: each target must be a served key, and each word one that nothing earlier in
`resolveWord` draws (otherwise the entry would never be used). A word goes in one of the two maps.
`apps/api/test/aliases.test.ts` checks all of this against `public/data/index.json` and
`public/data/icons/index.json`.
Unit tests cover each rule with fixtures. Seed `aliases.json` with ~50 entries from playing; it
grows over time.
*(v1.2, T9.5: 210 more to Quick, Draw! categories, 267 in all, and 1,035 to icons, for the word
list's words that nothing matched or rule 5 matched badly. Each was looked at with the drawing it
gets, and kept only if a player asked to draw the word would draw roughly that picture.)*

## 4. API (Next.js App Router, `apps/api/app/api/v1/...`)

### `GET /api/v1/drawing?word=<string>&lang=en` (`app/api/v1/drawing/route.ts`, `lib/drawings.ts`, `lib/icons.ts`, `lib/words.ts`)
- 400 if `word` is missing, empty or only whitespace → `{ "error": "missing-word" }`; or longer than
  64 Unicode characters → `{ "error": "word-too-long" }`. Checked before `lang`. (Type `ApiError`,
  which also holds `/resolve`'s codes and the 429's.)
- `lang` defaults to `en` and is compared case-insensitively; `en` and any `en-*` tag (`en-US`,
  `en-GB`, …) count as English. Anything else (including `en_US` and `eng`) → 200
  `{ matched: false, reason: "unsupported-language" }`.
- Resolve the word (`resolveWord`, §3, with `apps/api/data/aliases.json` and the icon index).
  - **Quick, Draw!:** load `public/data/<slug>.json` (module-level cache: read with `fs` on first
    use per server instance); pick a random one (`Math.random`) of its drawings (chosen in §2 step
    5, less those of §2a).
  - **Icons** *(v1.1, T8.9)*: load the key's bucket, `public/data/icons/<key[0]>.json` (cached the
    same way); a drawing's id is `<set>:<icon>`. The answer is the word's first drawing *(v1.2: a
    key can have several, and `all=1` lists the `others` below)*. `public/data/icons/index.json` is
    bundled (`lib/icons.ts`), so resolving never reads a file.
  - Public files are served by the CDN and not shipped with functions, so `next.config.ts` lists
    `public/data/*.json` and `public/data/icons/*.json` in `outputFileTracingIncludes` for this
    route. Checked in a production build: the route's trace holds all 27 icon files (26 buckets and
    the index).
  - *(v1.2, measured on a local production build)* The first request for a letter reads and parses
    its bucket, up to 735 KB: under 30 ms. Every data file in memory at once is about 37 MB.
- `word` in every response is echoed exactly as sent; `via` says which §3 rule matched, or
  `"icon"`, or *(v1.2)* `"icon-alias"`.
- **`source`** *(v1.1)*: `"quickdraw"` or `"icons"`, on every match.
- 200 response (type `DrawingResponse`; its matched fields are `MatchedFields`):
```json
{ "matched": true, "word": "cat", "category": "cat", "via": "exact", "source": "quickdraw",
  "drawing": { "id": "4567…", "strokes": [[[..],[..]]], "width": 256, "height": 256 },
  "attribution": "Quick, Draw! by Google Creative Lab, CC BY 4.0" }
```
- An icon match *(v1.1)*: `category` is `icons:<key>` (*(v1.2)* for an alias, its target's key),
  `via` is `"icon"` or `"icon-alias"`, `attribution` is the set's (`IconSetInfo.attribution`), and
  `set` gives its credit (type `IconSetAttribution`):
```json
{ "matched": true, "word": "lock", "category": "icons:lock", "via": "icon", "source": "icons",
  "drawing": { "id": "lucide:lock", "strokes": [[[..],[..]]], "width": 256, "height": 256 },
  "attribution": "Lucide by Lucide Contributors, ISC",
  "set": { "prefix": "lucide", "name": "Lucide", "author": "Lucide Contributors",
           "licence": "ISC", "licenceUrl": "https://github.com/lucide-icons/lucide/blob/main/LICENSE" } }
```
- **v1.0 copies** of the extension check only that `word`, `category`, `via` and `attribution`
  are strings and that `drawings` have strokes (`all=1`). They draw icon words unchanged:
  `test/icons.test.ts` runs v1.0's check, copied from commit `4feacfe`, on icon answers.
- No match: 200 `{ "matched": false, "word": "…", "reason": "no-category" }`.
- Headers: `Cache-Control: public, s-maxage=60` on every 200 (random pick, so keep CDN caching
  short); `no-store` on 400s.

#### `all=1`: every drawing of the category *(2026-12-22; the extension uses this)*
`GET /api/v1/drawing?word=<string>&lang=en&all=1` answers with all of the category's drawings (30),
in the data file's order, instead of one at random. The extension picks among them itself
(spec 03 §6). Type: `AllDrawingsResponse` in `packages/shared`.
```json
{ "matched": true, "word": "cat", "category": "cat", "via": "exact",
  "drawings": [ { "id": "4567…", "strokes": [[[..],[..]]], "width": 256, "height": 256 }, … ],
  "attribution": "Quick, Draw! by Google Creative Lab, CC BY 4.0" }
```
- **The value:** only `all=1` exactly. Any other value (`all=0`, `all=true`, `all=`) gives the
  one-drawing response above.
- **Unchanged:** the 400s (checked first), `lang`, and the no-match bodies are the same as
  without `all=1`.
- **Headers:** every 200 with `all=1` has `Cache-Control: public, s-maxage=86400`. The answer has
  no random part and changes only with a deploy, as for `/api/v1/categories`.
- **Size:** a category file is about 10 KB (3.4 MB for all 346 files), so one answer is about that.
  An icon word's answer is 1 to 5 KB, `others` included.
- **Icons** *(v1.1)*: `drawings` holds one drawing, the word's first.
- **`others`** *(v1.2, T9.3)*: an icon word's further drawings, for "Draw another" (spec 01), in the
  order of spec 03 §7. Left out when there are none.
  ```json
  "others": [ { "drawing": { "id": "ph:lock", "strokes": [[[..],[..]]], "width": 256, "height": 256 },
                "attribution": "Phosphor by Phosphor Icons, MIT",
                "set": { "prefix": "ph", "name": "Phosphor", … } } ]
  ```
  - They are the icons of all the word's `keys` (§3), in key order and then set order, without
    repeats, put through `orderByDifference`.
  - **Not in `drawings`, on purpose:** extensions up to 0.2.0 pick at random from `drawings`.
    This way they keep drawing the first one, and ignore `others`.

#### `scene=1`: with the word's recipes *(M11, T11.5; `lib/scenes.ts`)*
`GET /api/v1/drawing?word=<string>&all=1&scene=1` is the answer above plus `scenes` (type `WordScenes`), for
rich drawings (spec 11):
```json
"scenes": { "byHand": [ { "word": "cat", "subject": "cat", "drawings": ["4567…"], … } ],
            "byRule": [ … ],
            "parts": { "looks": { "sun": { … } }, "drawings": { "sun": [ { "id": "…", … } ] } } }
```
- **The value:** only `scene=1` exactly, and only with `all=1`. Otherwise the answer is what it was before,
  byte for byte. That is what every version up to 0.3.0 asks for.
- **`byHand` and `byRule`** are the word's recipes. Each names the drawings that it is for.
- **`parts`** is what these recipes put around their subject: how it looks, and its drawings. Of a word
  whose drawings the recipe names, only those are sent.
- **A word that isn't in our list** ("small police car", drawn as a car) gets the recipes of its picture.
- **No `scenes` field** if the word stays an outline.
- **Headers:** as with `all=1`. **Size:** usually 1 to 4 KB more, at most about 5 (1 to 2 KB compressed).
- **`/resolve` has no `scene=1`.** Every word with a recipe has a drawing as well, so it is drawable without
  one. `build-data` (spec 11 §11) stops with an error if a recipe is written for a word that has none.

### `GET /api/v1/resolve?words=<w1>,<w2>,…&lang=en` (`app/api/v1/resolve/route.ts`, `lib/words.ts`) *(T8.3, 2026-12-23)*
Which of up to 10 words can be drawn, without sending any drawing. The extension asks it while the
user picks a word (spec 07 §5). Types `ResolveResponse` and `ResolveResult` in `packages/shared`.
- **`words`:** split on commas; each entry trimmed; empty entries skipped (`cat,,dog,` is two
  entries). A comma can't be part of a word: skribbl.io's custom words are comma-separated.
- **400** (`Cache-Control: no-store`, type `ApiError`), checked in this order, before `lang`:
  - `{ "error": "missing-words" }`: no non-empty entry;
  - `{ "error": "too-many-words" }`: more than **10** entries (`MAX_RESOLVE_WORDS`);
  - `{ "error": "word-too-long" }`: an entry over 64 Unicode characters.
- **`lang`:** as for `/drawing`. Not English → 200 with every result
  `{ word, drawable: false, source: null }` and a top-level `"reason": "unsupported-language"`.
- **Resolution:** `matchWord` (`lib/words.ts`), the same function `/drawing` uses:
  `resolveWord` (§3). No data file is read.
- **200:** one result per entry, in order, duplicates kept; `word` is the entry, trimmed:
  ```json
  { "results": [
    { "word": "puppet", "drawable": false, "source": null },
    { "word": "cat", "drawable": true, "source": "quickdraw", "category": "cat", "via": "exact" },
    { "word": "lock", "drawable": true, "source": "icons", "category": "icons:lock", "via": "icon" }
  ] }
  ```
  `source`, `category` and `via` are what `/drawing` gives for the word.
- **Headers:** `Cache-Control: public, s-maxage=86400` on every 200; the answer changes only with a
  deploy.
- **CORS and the rate limit** apply as for every `/api/*` route (below).
- **Tests:** `test/resolve.test.ts`: each 400 and limit, order and duplicates, trimming, `lang`,
  `+` words, the cache header, the rate limit, and the same answer as `/drawing` for every
  category, alias key and deny entry. `test/icons.test.ts` checks the same for every served icon
  key, 9,296 *(T8.9; v1.2)*.

### `GET /api/health`
- 200 `{ "ok": true, "categories": 345, "dataVersion": 1, "dataHash": "78865bc4bfeea77b",
  "icons": 9296, "iconsVersion": 2, "iconsHash": "a9065eaceb6ee661" }` *(the numbers follow the
  data; these are v1.2's before the user's review)*:
  `categories` is the number of categories in `index.json`; `dataVersion` and `dataHash` are
  its `version` and `dataHash`. *(v1.1, T8.9)* `icons`, `iconsVersion` and `iconsHash` are the
  same for `icons/index.json` (the number of served keys). *(M11)* `scenes`, `scenesVersion` and `scenesHash`
  are the same for `scenes/index.json` (the number of words with a recipe). (Type: `HealthResponse` in
  `packages/shared`.)
- *(2026-12-27)* **The extension asks this** to know whether what it has cached is still what the API serves
  (spec 01 "Background worker"). So every change of the data must change a hash.
- All three `index.json` files are imported, so they are bundled at build time and the response
  describes the data deployed with that build. Compare the hashes with the committed files to
  check a deploy.
- Headers: `Cache-Control: no-store`. Not versioned (`/api/health`, not `/api/v1/health`).

### `GET /api/v1/categories`
Returns `index.json` plus the alias keys: `{ version, dataHash, generatedAt, categories, aliases }`,
`aliases` being the alias table's keys, sorted (not the deny list). Type `CategoriesResponse`.
`Cache-Control: public, s-maxage=86400` (it changes only with a deploy).

### `GET /` *(2026-12-27)*
The front page: what AutoSketch is, drawn live, how to install it, and the credits.
- **Files:** `app/page.tsx`, `app/page.module.css` and `app/_front/`. Static, like `/privacy`, and outside the
  proxy's matcher. The pictures are the store's and the README's own files, imported from where they are.
- **The drawing** is made in the visitor's browser: `_front/sketchpad.tsx` draws the scenes of
  `_front/scenes.json` with `packages/shared`'s copy of the game's canvas, so the finished picture is the
  composer's, pixel for pixel. It asks nothing of the API or of anyone else.
  - It draws one scene, then waits for "Draw another". Until a scene is done, its word is shown as blanks.
  - With "reduce motion" set in the system, the picture is there at once.
- **The scenes** come from `pnpm --filter recipes gallery`, which also makes the README's pictures. Run it
  after a change to one of their recipes.
- **The download** is always the newest GitHub release.
- **Tests:** `test/front-page.test.tsx`.

### `GET /privacy` *(T7.3, 2026-12-22)*
The privacy statement, linked from the store listings and the README.
- **Files:** `app/privacy/page.tsx`, with the root layout `app/layout.tsx` (pages need one; the API
  routes don't use it).
- **Serving:** static, prerendered at build time. It is outside the proxy's matcher (`/api/:path*`),
  so it is never rate-limited.
- **What it says:**
  - Only the offered words (1 to 5, while you choose) and the word to draw leave the browser, and
    only while the switch is on *(v1.1, T8.7; spec 07 §8; the PRD's NFR6)*.
  - The server uses the words to find drawings and doesn't store them.
  - The IP address is used for the rate limit (60 a minute) and deleted within 60 s. These numbers
    come from `RATE_LIMIT` and `RATE_WINDOW_MS` in `lib/rate-limit.ts`.
  - Vercel's own request logs hold the URL (so the word) and maybe the IP for a short time, under
    Vercel's rules. Answers are cached in its network by word for up to a day.
  - Upstash runs the rate-limit counter.
  - *(2026-12-24)* The use of the data complies with the Chrome Web Store User Data Policy, including
    the Limited Use requirements. Chrome asks for this sentence on the extension's own website.
  - *(T11.9)* The extension may also ask whether the drawings have changed (`/api/health`, spec 01); that
    request holds no words.
  - Settings, each by name, are in the browser's sync storage; status, the words looked up, their drawings
    and colours, and which offered words are drawable are in session storage.
  - *(T11.9)* An image that the user drops or pastes is turned into lines in the browser, and is neither sent
    nor kept (spec 09 §8).
  - *(v1.1)* The missed-words list (up to `MISSED_WORDS_LIMIT`, 100) is in local storage and never
    leaves the device.
  - Quick, Draw! credit; not affiliated with skribbl.io or Google.
- **Tests:** `test/privacy.test.tsx` renders the page and checks these statements against the
  code's values.
- **Date:** change the page's date whenever its content changes.

CORS and the rate limit below apply to every `/api/*` route. They live in `apps/api/proxy.ts`
(Next.js 16's name for middleware; logic in `lib/guard.ts`, `lib/cors.ts` and the rate-limit files below),
which runs on Node before the route. On Vercel it also runs before the CDN cache, so it sees every
request, cached or not.

### CORS
Allow origin `chrome-extension://<EXTENSION_ID>` (env `ALLOWED_ORIGINS`, comma-separated exact
origins, so dev and store IDs both work; unset → no origin allowed). Methods: GET only.
- Every `/api/*` response has `Vary: Origin`. For an allowed `Origin` it also has
  `Access-Control-Allow-Origin: <origin>` and `Access-Control-Expose-Headers: Retry-After`.
- Preflight (`OPTIONS`) → 204; for an allowed origin with `Access-Control-Allow-Origin`,
  `Access-Control-Allow-Methods: GET`, `Access-Control-Max-Age: 86400`. Preflights are not rate-limited.
- Other origins are still served, just without CORS headers. Browsers enforce CORS, so pages from
  other origins can't read the response; this is not access control.
- **The extension doesn't depend on this.** Its background service worker fetches the API with the
  host permission for `WXT_API_BASE` (spec 05 §1), and host permissions exempt extension fetches
  from CORS. The allowlist only matters for fetches from web pages or content scripts, which CORS does
  apply to. So `ALLOWED_ORIGINS` can be left unset until a store ID exists.

### Abuse limits
*(T6.4, 2026-12-22: shared counters in Upstash Redis. v1 kept per-instance counters in memory;
live, a client opening a new connection per request was never limited, ~165/min, TASKS T2.5.)*

**The limit.** At most **60 requests per IP in any rolling 60 s**, counting every `/api/*` request
except preflights, keyed by `x-real-ip`, else the first `x-forwarded-for` entry (Vercel sets both
and overwrites what the client sends). Over the limit → **429** `{ "error": "rate-limited" }` with
`Retry-After: <seconds until the oldest counted request leaves the window>` (at least 1) and
`Cache-Control: no-store`, plus CORS headers for allowed origins. Rejected requests are not counted,
so a client that waits `Retry-After` gets through.

**Where the counts live.** An Upstash Redis database, shared by every Vercel instance and region.
The proxy talks to it over Upstash's REST API with `@upstash/redis`.

**Algorithm: sliding-window log, exact.** Per IP, a sorted set of the times (ms) of its counted
requests. One Lua script per request (`EVALSHA`), so the read and the write are atomic even when
requests from one IP arrive at several instances at once:
```lua
-- KEYS[1] = "autosketch:rl:<ip>"; ARGV = now (ms), window (60000), limit (60), a unique member
-- (shortened: the real script, in lib/redis-rate-limit.ts, reads ARGV with tonumber)
redis.call("ZREMRANGEBYSCORE", KEYS[1], "-inf", now - window)  -- drop what left the window
local count = redis.call("ZCARD", KEYS[1])
if count < limit then
  redis.call("ZADD", KEYS[1], now, member)
  redis.call("PEXPIRE", KEYS[1], window)                       -- idle keys disappear
  return {1, limit - count - 1}                                -- allowed, remaining
end
local oldest = redis.call("ZRANGE", KEYS[1], 0, 0, "WITHSCORES")
return {0, oldest[2] + window - now}                           -- rejected, ms until a slot frees
```
- A time counts while `now - t < 60000`, as in v1. `now` is the instance's clock (`Date.now()`);
  Vercel's clocks are synchronized, and a skew of a few ms only moves the window's edge by as much.
- The member is `<now>-<random>`, so two requests in the same millisecond both count.
- **Why not `@upstash/ratelimit`'s `slidingWindow`:** it estimates the rolling count from two fixed
  windows, weighting the previous one as if its requests were spread evenly. A client can then get
  more than 60 through in some rolling 60 s (e.g. 60 at the end of one window and about 30 more
  half-way into the next). The log is exact, which is what T6.4's check ("no more than 60 in any
  60 s") asks for.
- **Cost:** Upstash bills a script as one command plus one per `redis.call`: **5 commands per
  allowed request, 4 per rejected one**. The free tier's 500,000 commands a month cover about
  100,000 API requests. Every request counts, cached or not, because the proxy runs before the CDN.
- **Size:** at most 60 members per IP, and the key expires 60 s after its last counted request.

**Environment** (Vercel project env, server-side only; never in the extension, spec 05):
- `KV_REST_API_URL` and `KV_REST_API_TOKEN`: what Vercel's Upstash integration (Marketplace →
  Upstash → Redis, connected to the project) sets.
- Or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, for a database made on upstash.com.
  If both pairs are set, this one is used. A pair is used only whole; the read-only token is never
  used (the script writes).

**When Redis isn't there.**
- **Not configured** (neither pair complete: local dev, tests, a preview without the integration):
  the v1 in-memory limiter, per instance, as before. The instance logs this once.
- **Configured but failing: fail open.** If the script call throws (network, auth, Upstash down) or
  takes longer than **500 ms**, the request is **allowed** and not counted anywhere. The instance
  logs a warning at most once a minute, and skips Redis for the next **10 s**, so an outage doesn't
  add up to 500 ms to every request. No retries: the next request tries again. Availability wins
  over the limit; the CDN and Vercel's own protections still apply.

**Code:** `lib/rate-limit.ts` (the limit's numbers, and the in-memory limiter kept for "not configured"),
`lib/redis-rate-limit.ts` (the script and fail-open), `lib/limiter.ts` (picks one from the
environment), `lib/guard.ts` (now async), `proxy.ts`.

**Tests:** the script runs on an in-process fake Redis (`ioredis-mock`, which runs Lua), so the
real script is tested on every `pnpm test`; fail-open uses a fake that throws or hangs. The same
script tests also run against a real Upstash database when `UPSTASH_TEST_REDIS_REST_URL` and
`UPSTASH_TEST_REDIS_REST_TOKEN` are set (skipped otherwise). `apps/api/scripts/rate-limit-live.ts`
is T6.4's live check: 80 requests from one IP, a new connection each, 10 at a time.

## 5. Environment
| Var | Example |
|---|---|
| `ALLOWED_ORIGINS` (Vercel env; locally `apps/api/.env.local`, see `.env.example`) | `chrome-extension://abcd…,chrome-extension://efgh…` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` (Vercel env, set by the Upstash integration; §4 "Abuse limits") | `https://<name>.upstash.io`, `AX…` |
| or `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (an upstash.com database) | same |
| Extension `WXT_API_BASE` (`apps/extension/.env`, see `.env.example`) | `https://auto-sketch.vercel.app` |

If `WXT_API_BASE` is unset or empty, the extension uses the production URL,
`https://auto-sketch.vercel.app` (`apps/extension/src/api-base.ts`, T4.6). Trailing slashes are
dropped. The value is read at build time, both for the background's fetches and for the manifest's
host permission, so the two always agree.

## 6. Tests
- Unit: `normalizeWord`, `resolveCategory` (fixtures per rule).
- Route test: `/api/health` returns `ok`, 345 categories, and the committed `index.json`'s version
  and hash.
- Data test: the committed `index.json` lists every category and has the `dataHash` of the files.
- Route tests (`apps/api/test/drawing.test.ts`): missing word → 400; known word → matched with valid strokes; unknown → `matched:false`.
- `apps/api/test/categories.test.ts`: index plus sorted alias keys, cache header.
- *(M11)* `apps/api/test/scenes.test.ts`: without `scene=1` the answer is as before, byte for byte; each
  recipe's parts come with it and no others; words without a scene, and words that aren't in our list.
- `apps/api/test/guard.test.ts`, `rate-limit.test.ts`: CORS header present for an allowed origin and
  absent otherwise; preflight; 61st request in a minute → 429 with `Retry-After`; per-IP counting;
  the proxy matcher covers `/api/*` only.
