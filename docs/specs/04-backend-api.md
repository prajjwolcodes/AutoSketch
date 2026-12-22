# Spec 04 — Data pipeline and API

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
6. Write `apps/api/public/data/<slug>.json`:
   `{ category, attribution, drawings: [{ id: key_id, strokes }] }` (slug = lowercase, spaces → `-`;
   all 345 slugs are unique and match `[a-z0-9-]`). `attribution` is
   `"Quick, Draw! by Google Creative Lab, CC BY 4.0"`; `drawings` are the chosen 30 in ascending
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
  size, the 5 largest files, categories with fewer than 30 drawings, and the step 3 rejection summary.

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
Returns `{ category, via: "exact" | "alias" | "plural" | "compact" | "partial" }`.

**Alias file** `apps/api/data/aliases.json` (type `AliasTable` in `packages/shared`):
`{ "aliases": { "<word>": "<category>" }, "deny": ["<word>"] }`. Keys and deny entries are written in
normalized form. Each alias target must be a category, and no alias key may itself be a category
(rule 1 would win). The deny list is for words a rule would match wrongly, mostly rule 5 (e.g.
`"dog house"` → `"house"`, `"sea lion"` → `"lion"`). It blocks the whole word and its plural,
not longer phrases: "big dog house" still → "house". A deny entry must not be a category or an
alias, and must be a word some rule would otherwise match.
`apps/api/test/aliases.test.ts` checks all of this against `public/data/index.json`.
Unit tests cover each rule with fixtures. Seed `aliases.json` with ~50 entries from playing; it grows over time.

## 4. API (Next.js App Router, `apps/api/app/api/v1/...`)

### `GET /api/v1/drawing?word=<string>&lang=en` (`app/api/v1/drawing/route.ts`, `lib/drawings.ts`)
- 400 if `word` is missing, empty or only whitespace → `{ "error": "missing-word" }`; or longer than
  64 Unicode characters → `{ "error": "word-too-long" }`. Checked before `lang`. (Type `ApiError`.)
- `lang` defaults to `en` and is compared case-insensitively; `en` and any `en-*` tag (`en-US`,
  `en-GB`, …) count as English. Anything else (including `en_US` and `eng`) → 200
  `{ matched: false, reason: "unsupported-language" }`.
- Resolve the category (§3, with `apps/api/data/aliases.json`); load `public/data/<slug>.json`
  (module-level cache: read with `fs` on first use per server instance); pick a random drawing
  (`Math.random`) from its 30 (chosen in §2 step 5). Public files are served by the CDN and not
  shipped with functions, so `next.config.ts` lists `public/data/*.json` in
  `outputFileTracingIncludes` for this route.
- `word` in every response is echoed exactly as sent; `via` says which §3 rule matched.
- 200 response:
```json
{ "matched": true, "word": "cat", "category": "cat", "via": "exact",
  "drawing": { "id": "4567…", "strokes": [[[..],[..]]], "width": 256, "height": 256 },
  "attribution": "Quick, Draw! by Google Creative Lab, CC BY 4.0" }
```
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

### `GET /api/health`
- 200 `{ "ok": true, "categories": 345, "dataVersion": 1, "dataHash": "78865bc4bfeea77b" }`:
  `categories` is the number of categories in `index.json`; `dataVersion` and `dataHash` are
  its `version` and `dataHash`. (Type: `HealthResponse` in `packages/shared`.)
- `index.json` is imported, so it is bundled at build time and the response describes the data
  deployed with that build. Compare `dataHash` with the committed `index.json` to check a deploy.
- Headers: `Cache-Control: no-store`. Not versioned (`/api/health`, not `/api/v1/health`).

### `GET /api/v1/categories`
Returns `index.json` plus the alias keys: `{ version, dataHash, generatedAt, categories, aliases }`,
`aliases` being the alias table's keys, sorted (not the deny list). Type `CategoriesResponse`.
`Cache-Control: public, s-maxage=86400` (it changes only with a deploy).

CORS and the rate limit below apply to every `/api/*` route. They live in `apps/api/proxy.ts`
(Next.js 16's name for middleware; logic in `lib/guard.ts`, `lib/cors.ts`, `lib/rate-limit.ts`),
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
v1: rely on Vercel's CDN plus simple in-memory per-IP limiting (60 req/min) in middleware:
- At most **60 requests per IP in any rolling 60 s** (sliding window), per `/api/*` request,
  keyed by `x-real-ip`, else the first `x-forwarded-for` entry (Vercel sets both and overwrites
  what the client sends). Over the limit → **429** `{ "error": "rate-limited" }` with
  `Retry-After: <seconds until the oldest counted request leaves the window>` and
  `Cache-Control: no-store`, plus CORS headers for allowed origins. Rejected requests are not counted.
- **Approximate:** the counters live in memory, **per serverless instance**. Vercel may run several
  instances (and regions) at once and starts new ones cold with empty counters, so a client spread
  across instances can exceed 60/min in total, and a cold start resets its count. Live, it stops a
  client that reuses its connection, but a client opening a new connection per request was never
  limited (~165/min, TASKS T2.5).

**Before release the counters move to Upstash Redis rate limiting** (TASKS T6.4), so the limit holds
across instances and connections. That task updates this section first (env vars, algorithm, what
happens when Redis is unreachable).

## 5. Environment
| Var | Example |
|---|---|
| `ALLOWED_ORIGINS` (Vercel env; locally `apps/api/.env.local`, see `.env.example`) | `chrome-extension://abcd…,chrome-extension://efgh…` |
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
- `apps/api/test/guard.test.ts`, `rate-limit.test.ts`: CORS header present for an allowed origin and
  absent otherwise; preflight; 61st request in a minute → 429 with `Retry-After`; per-IP counting;
  the proxy matcher covers `/api/*` only.
