# Spec 07 — Word choices: highlight what AutoSketch can draw; missed words

*Status: approved 2026-12-22 (M8, v1.1), with one change in review: Combination turns are drawn
side by side (§6). Built so far: §6's Combination turns (T8.2), §5's API route (T8.3), the
highlight of §3–5 (T8.5).*

While you choose your word, AutoSketch outlines in green the words it can draw, with a small
pencil badge. **You still click**: the extension never picks a word (PRD §3 keeps auto-picking a
non-goal). It also keeps a local list of the words it couldn't draw, so the alias table can grow.

Observed on the live site on 2026-12-22 with a throwaway Playwright probe (two players in a private
room, Chrome; Normal mode with 3 words, Combination mode with 5), and read from the game's code
(`game.js`). Behavior only, as in spec 02; **don't copy their code.**

## Decisions (approved 2026-12-22)
1. **Offered words leave the browser.** While the switch is ON, the 1–5 words you're offered go to
   our API. Until now only the word being drawn did (PRD NFR6). The privacy page, the store's
   privacy answers and the PRD change with this (§8).
2. **Combination mode:** the highlight skips it. A Combination turn draws both words side by side
   when both are drawable, and nothing otherwise (§6). This fixes a v1 bug found live: v1 draws a
   **bat** (the animal) for "eye+baseball bat". *(Changed in review: the draft skipped Combination
   turns too.)*
3. **The missed-words list holds both kinds of miss:** your turn's word with no drawing, and offered
   words that aren't drawable (§7). That's about 3 times as many words to learn from. Each entry
   says which kind it was.
4. **The highlight touches the page as little as possible:** one data attribute on each drawable
   word and one `<style>` element, both removed when the choice ends (§4).

## 1. What the user sees
- During the choose phase (15 s), each offered word AutoSketch can draw gets a green outline and a
  small round green badge with a white pencil at its top-right corner. The others look as before.
- Nothing is marked:
  - while the switch is OFF;
  - in Combination mode;
  - if the server can't be reached or answers late (after the choice ended).
  The popup's status doesn't change for any of these.
- It is the same whether the drawing would come from Quick, Draw! or from an icon (spec 08). The
  answer's `source` is kept on the mark (§4) but not shown.
- On a Combination turn, both words are drawn side by side if AutoSketch can draw both (§6).

## 2. The choose phase on the page
*(Seen live 2026-12-22 unless marked "from code".)*

| Name | Selector | Meaning |
|---|---|---|
| `wordChoices` | `#game-canvas .overlay-content .words` | The box of offered words. Always in the page (in the HTML); `display: none` unless it has class `show` |
| `wordChoice` | `#game-canvas .overlay-content .words .word` | One offered word: a `div` whose text is the word, with a `click` listener |

These go into spec 02 §1 and `selectors.ts` together (T8.4; `selectors.test.ts` checks the two
match). `LOBBY_SELECTORS.wordChoice` (`#game-canvas .words .word`, spec 02 §9) is the same element,
for the smoke test.

- **For the drawer:** `wordChoices` gets class `show`, its children are replaced by the new words, and
  the overlay slides down from the top (`.overlay-content` `top` animates from −100% to 0%, about
  0.8 s). With 3 words offered, `wordChoice` matched exactly 3 elements: "Wales", "run", "puppet".
  The text is the word as the game shows it (case kept, spaces inside multi-word words).
- **For the guessers:** `wordChoices` has no `show` and no children; `.overlay-content .text` says
  "<name> is choosing a word!".
- **`#game-wrapper` has `toolbar-hidden` during the whole choose phase**, for the drawer too. It loses
  it when the drawer's turn starts (spec 02 §2).
- **After the pick, nothing in `wordChoices` changes.** It keeps `show` and its words; the overlay only
  slides off the top. A `MutationObserver` on it (subtree, childList, attributes) saw **no mutation
  at all** between the click and 1.5 s into the turn. The words go away at the next state change
  (from code: every overlay state removes `show` from all of `.overlay-content`'s children first),
  or are replaced at the next choice. **So the end of the choice must be read from `#game-wrapper`,
  not from the words.**
- **Word count:** the lobby's "Word Count" (`#item-settings-wordcount`) is 1–5; 3 by default.
- **`.reveal` also has a `.word`** (`.overlay-content .reveal span.word`, "The word was …"), so a
  selector without `.words` would match it too. `#game-canvas .word` matched 4 elements with 3 words
  offered.
- **Combination mode** (`#item-settings-mode` value 2), 5 words:
  - `wordChoices` holds **10** `wordChoice` elements, first and second candidates interleaved in DOM
    order;
  - each second candidate has inline `style="display: none"`;
  - the text reads "Choose the first word";
  - clicking a first word hides the first candidates and shows the second ones ("Choose the second
    word"), changing only `style` attributes;
  - after the second click, the drawer's `#game-word .word` reads **`eye+baseball bat`**: the two
    words joined with `+`, no spaces around it.

## 3. Detecting a choice
A **choice is showing** when all of these hold:
1. `gameRoot` is displayed (in a room);
2. `wrapper` has `toolbar-hidden` (your turn hasn't started);
3. `wordChoices` is displayed;
4. it has at least one `wordChoice`, and **every** `wordChoice` in it is displayed.

If 1–3 hold but some `wordChoice` is hidden, it's **Combination mode**: nothing is sent or marked.

The watcher (`apps/extension/src/skribbl/word-choice.ts`, T8.5):
- **Observes:**
  - `wordChoices` (childList, subtree, attributes `class` and `style`);
  - `wrapper` (attribute `class`).
  Debounced 50 ms, as the turn detector (spec 02 §2). If either element isn't there yet, it waits
  for them the way the turn detector does.
- **Runs only while the switch is ON**, started and stopped with the turn detector. OFF: no observer,
  no timer, no message, no mark.
- **A choice** is the list of offered words (trimmed text, in DOM order) plus the time it was first
  seen. The same list showing again later (a new turn) is a new choice.
- **When a choice starts,** it sends one `RESOLVE_WORDS` with the distinct words. When the answer
  comes and the same choice is still showing, it marks the drawable words (§4). An answer for a
  choice that has ended is dropped.
- **When the choice ends** (any condition above fails, including `wrapper` losing `toolbar-hidden`
  when the turn starts), or the switch goes OFF, or the content script stops: it removes every mark
  and the stylesheet at once.
- **Errors** in its callbacks go to the controller's `fail` (spec 01, T6.1), like the turn
  detector's.

**Built (T8.5, 2026-12-23):** `readWordChoice` and `createWordChoiceWatcher` in `word-choice.ts`;
the controller starts and stops it with the turn detector. Where the text above is silent:
- The end of a choice is checked in the observer's callback itself, so the marks go at once; only
  finding a new choice waits the 50 ms debounce.
- A choice is its elements as well as its words: the same words in new elements (the next turn) are
  a new choice and are asked about again.
- Empty words aren't sent; a choice with none sends nothing.
- A `RESOLVE_WORDS` that rejects (no background) marks nothing and isn't an error.

**Self-check (spec 02 §8):** `wordChoices` joins the selectors required in a room. It is always in
the page, so its absence means the markup changed.

## 4. Marking
- **The mark** is the attribute `data-autosketch-drawable="quickdraw"` or `"icons"` on the
  `wordChoice` element. Nothing else on the game's elements changes:
  - no text, no child elements: the word's `textContent` stays exactly the word, which the game and
    our smoke test read;
  - no classes, no inline styles, no listeners;
  - no events dispatched, never a click.
- **The style** is one `<style id="autosketch-word-choice">` element in `document.head`. It is added
  with the first mark and removed with the last:
  ```css
  #game-canvas .overlay-content .words .word[data-autosketch-drawable] {
    position: relative;                  /* for the badge; no offsets, so the layout doesn't move */
    border-color: #22c55e !important;    /* the game's border is .15em solid #fff */
    box-shadow: 0 0 0 .12em #22c55e;
  }
  #game-canvas .overlay-content .words .word[data-autosketch-drawable]::after {
    content: ""; position: absolute; top: -.45em; right: -.45em; width: .9em; height: .9em;
    border-radius: 50%; background: #22c55e url("data:image/svg+xml,<white pencil>") center / 70% no-repeat;
    pointer-events: none;                /* the click still goes to the word */
  }
  ```
  The selector in the CSS comes from `selectors.ts` (it is built from `SELECTORS.wordChoice`), so no
  selector is written twice. `#22c55e` is the badge green of spec 05 §3. The pencil is our own
  SVG (`MARK_CSS` in `word-choice.ts`).
- **Hover:** the game turns the word white on hover. The outline stays green.

## 5. Asking the API
### Message (`packages/shared/src/messages.ts`)
```ts
// content → background
{ type: "RESOLVE_WORDS"; words: string[] } → ResolveReply
type ResolveReply =
  | { results: { word: string; drawable: boolean; source: "quickdraw" | "icons" | null }[] }
  | { error: string };
```
### Background (`apps/extension/src/background/resolve.ts`)
- **Answers locally first:** a word already in the drawing cache's word map (spec 01 "Background
  worker") is answered from it, by `normalizeWord`.
- **One request for the rest:**
  - `GET ${WXT_API_BASE}/api/v1/resolve?words=<w1>,<w2>,…`, each word `encodeURIComponent`ed and
    joined with literal commas;
  - 10 s timeout, no `lang`.
- **Cache:** answers are cached per normalized word for the browser session, up to 500 words, the
  oldest dropped first. They are mirrored to `chrome.storage.session` under `resolve-words`, read
  once per worker start. Errors aren't cached.
- **Replies:** the same error texts as `GET_DRAWING` (spec 01). On any error the content script marks
  nothing; the next choice asks again.

### API: `GET /api/v1/resolve?words=<w1>,<w2>,…&lang=en` (`app/api/v1/resolve/route.ts`)
- **`words`** is split on commas and each entry trimmed. Commas can't be inside a word: skribbl.io's
  custom words are comma-separated (spec 02 §9).
  - Empty entries are skipped, and the limits below count the others: `cat,,dog,` is two entries.
    *(Settled 2026-12-23 in T8.3; the draft didn't say. The extension never sends one.)*
  - Built in T8.3; spec 04 §4 now has the route.
- **400** (`Cache-Control: no-store`, type `ApiError`), checked in this order:
  - `{ "error": "missing-words" }`: no non-empty entry;
  - `{ "error": "too-many-words" }`: more than **10** entries (the game offers at most 5);
  - `{ "error": "word-too-long" }`: an entry over 64 Unicode characters.
- **`lang`:** as for `/api/v1/drawing`. Not English → 200 with every result
  `{ word, drawable: false, source: null }` and a top-level `"reason": "unsupported-language"`.
- **Resolution:** each word is resolved exactly as `/api/v1/drawing` would resolve it: spec 04 §3,
  the icon rules of spec 08 §2 (since T8.9, `resolveWord`), and the Combination rule (§6). No drawing file is
  read.
- **200** `{ "results": [ … ] }`. One result per entry, in order, duplicates included; `word` is the
  entry as sent (trimmed):
  ```json
  { "results": [
    { "word": "puppet", "drawable": false, "source": null },
    { "word": "cat", "drawable": true, "source": "quickdraw", "category": "cat", "via": "exact" },
    { "word": "lock", "drawable": true, "source": "icons", "category": "icons:lock", "via": "icon" }
  ] }
  ```
  `category` and `via` are as in `/api/v1/drawing` (spec 08 §5).
- **Caching:** `Cache-Control: public, s-maxage=86400`. The answer changes only with a deploy, like
  `all=1`.
- **Rate limit and CORS:** as every `/api/*` route (spec 04 §4). One choice costs one request.
- **Types:** `ResolveResponse` and `ResolveResult` in `packages/shared/src/api.ts`.

## 6. Combination mode
*(Changed 2026-12-22 in review: the draft gave Combination turns no drawing; they are now drawn
side by side when both words are drawable.)*

- **Choice:** skipped (§3). No request, no mark.
- **The v1 bug:** the drawer's word is `first+second` (§2). v1 normalizes the `+` away and joins
  the words ("eye+baseball bat" → "eyebaseball bat"), and rule 5 then matches the last word.
  Checked with the real `resolveCategory` and the committed data on 2026-12-22:
  - "eye+baseball bat" → **bat** (the animal);
  - "cloud+London Eye" → **eye**.

  The other four pairs tried matched nothing.

### The turn (T8.2)
1. **Split.** `splitCombination(word, joiner)` in `packages/shared/src/words/combination.ts`. The
   controller passes `COMBINATION_JOINER` from `selectors.ts`, where the game's constants live:
   - a word without `+` isn't a Combination word (`null`): the turn goes on as usual;
   - otherwise it splits on `+`. Exactly two parts, each trimmed and non-empty, give
     `{ first, second }`: "eye+baseball bat" → "eye" and "baseball bat";
   - anything else is **malformed**: "C++", "a+b+c", "+b", "a+".
2. **Malformed:** status `no-match` with the whole word. No request.
3. **Ask for both parts:** one `GET_DRAWING` per part, sent together, both awaited.
   - Each part resolves as a word on its own: Quick, Draw!, aliases, then icons (spec 08 §2).
   - Each part picks from its own category's round (spec 03 §6), as the same word would in a normal
     turn. Two parts of one category get two different drawings, unless it has only one (an icon
     word).
4. **Both drawable:** the two are drawn side by side (spec 03 §2a): the first word in the left half
   of the canvas, the second in the right half, each fitted to its half with the usual margin.
   - One plan for both, so one time budget covers both (spec 03 §3).
   - The status shows the whole word: "Drawing 'eye+baseball bat'…", then "Drew …".
   - The turn check before each stroke compares the drawer's word with the whole word, as for any
     turn.
5. **A part with no drawing** (`no-category` or `unsupported-language`): status `no-match` with the
   whole word, and nothing drawn, whatever the other part's answer. Half the word would mislead the
   guessers.
6. **Otherwise, an error for either part:** status `error`, with the first part's error if both
   failed. Nothing drawn.

**API:** a `word` that contains `+` (before normalizing) never matches, in `/drawing` and
`/resolve`. v1.1 sends only the parts. The rule protects copies of v1.0, which send the joined word
as it is and would draw the bat.

**How often it helps** (`docs/reports/`: `coverage-m8.md`, `coverage-m9.md`):
- Both words of a random pair are drawable 47.7% of the time in v1.2 (4.3% in v1.1, 1.1% in v1.0).
- If the drawer could see which words are drawable, a drawable pair would be on offer 94.2% of the
  time (25.1% in v1.1), with 3 words offered for each part. The highlight skips Combination mode, so
  the drawer picks without that help. Marking both rounds is a later idea (§10).

## 7. Missed words (local)
The words AutoSketch couldn't draw, kept on this device only, so you can grow
`apps/api/data/aliases.json` from real games.
- **What counts:**
  - your turn's word, when `GET_DRAWING` answers no-match (`no-category`);
  - each part of a Combination turn word that has no drawing (§6). The parts are sent as
    `GET_DRAWING` words, so they count as turn words;
  - an offered word that `/resolve` says isn't drawable.

  Not counted:
  - errors;
  - `unsupported-language`;
  - the joined Combination word, which is never sent. The background also skips any word with a
    `+`;
  - anything while the switch is OFF (no requests are made then).
- **Where:**
  - `chrome.storage.local` under `missed-words`, as
    `{ version: 1, words: { word, count, lastAt, turn }[] }`, newest first;
  - `turn` is true once the word has come up as a word you had to draw.
  - The background is the only writer (`src/background/missed.ts`), and its writes run one after
    another, like the settings writes (spec 01).
  - *(T8.6, 2026-12-23)* The popup reads the key and follows `storage.onChanged`; its Clear sends
    `{ type: "CLEAR_MISSED_WORDS" }` → `{ ok: true } | { error }`, and the background empties the
    list. The list logic (`addMissedWord`, `parseMissedWords`) is in `packages/shared`.
  - Misses are recorded without making the reply wait, and a failed write is dropped.
- **De-duplicated** by `normalizeWord`. A repeat moves the entry to the front, adds 1 to `count`,
  keeps the newest spelling and sets `turn` if this one was a turn.
- **At most 100 entries;** the oldest goes. About 6 KB.
- **Popup** (spec 05 §2): a collapsed **"Missed words (N)"** section (`<details>`) below the
  settings.
  - Newest first; each word with `×count` when above 1, and a dot when it came up on your turn.
  - **Copy:** copies the words, one per line, with `navigator.clipboard.writeText` from the click.
    *Verified 2026-12-23 (T8.6):* in Chrome's real toolbar popup, opened with
    `chrome.action.openPopup()` and clicked with trusted input over CDP, it copies with only the
    `storage` permission; `clipboard-write` reads "granted". If a browser refuses anyway, the
    popup shows the words selected in a read-only textarea instead.
  - **Clear:** empties the list.
  - Hidden when the list is empty.
- **Privacy:** never sent anywhere. The /privacy page says it exists and stays local.

## 8. Privacy and scope changes (landed with T8.7, 2026-12-23)
- **PRD NFR6:** "The only data sent off-device is the word being drawn and, while you choose, the
  words you're offered (1–5). Only while the switch is ON."
- **`/privacy`** (spec 04 §4): the same, plus the local missed-words list; new date. Its test
  checks the statements.
- **Store listing** (`apps/extension/store/listing.md`): the privacy answers say "the words offered
  to the user and the word being drawn".
- **PRD open question 2** ("auto-pick the word the bot can draw?") is answered: no auto-pick. The
  bot highlights, and the user picks.
- **Permissions:** none added. `storage` covers `storage.local`, and the API origin is already a host
  permission.

## 9. Tests
- **Fake page** (spec 06 §2):
  - the overlay markup: `.overlay-content` with `.text`, `.words`, `.reveal span.word`;
  - helpers `offerWords(words, { combination })`, `pickWord(i)` (and `pickSecond(i)`);
  - `startMyTurn` after a pick, leaving `.words` as the game does (§2).
- **Watcher** (`test/word-choice.test.ts`):
  - OFF: no observer, timer or message;
  - one `RESOLVE_WORDS` per choice;
  - only drawable words marked;
  - marks and the style gone on the pick and turn start, on OFF and on `stop()`;
  - Combination: nothing sent or marked;
  - an answer after the choice ended changes nothing;
  - an error marks nothing;
  - the words' text unchanged and no event dispatched on them.
- **Background:** local answers from the drawing cache, the URL and its encoding, the session
  mirror, each error, the 500-word cap.
- **API** (`test/resolve.test.ts`):
  - each 400, the 10-entry and 64-character limits;
  - order and duplicates kept;
  - `lang`;
  - "+" words;
  - the cache header;
  - the same answer as `/drawing` for every category and alias.
- **Combination turns** (T8.2):
  - `splitCombination`: no `+`, two parts, trimming, each malformed form;
  - controller, on the fake page: two `GET_DRAWING`s with the parts; both drawn, the first part's
    strokes in the left half and the second's in the right; a part with no drawing → `no-match`,
    nothing drawn, also when the other part errs; an error → `error`; malformed → no request;
    an abort while waiting → nothing drawn.
- **Missed words:** de-duplication, order, the 100 cap, the `turn` flag; nothing written for
  errors, a joined Combination word or OFF; a Combination part with no drawing written as a turn
  word; the popup section (list, copy, clear, hidden when empty).
- **Live** (`e2e/live-v11.ts`, T8.11; `live-smoke.ts` stays v1.0's one-turn test): with custom words
  mixing drawable and undrawable ones, B's offered words are marked as expected before the pick, the
  screenshot shows it, and no mark is left after the pick. Then Combination-mode turns: two drawable
  words are drawn side by side (screenshot); a pair with an undrawable word gets `no-match` and draws
  nothing.
  *As built (2026-12-23):* "as expected" means the API's own `/api/v1/resolve` answer for the
  offered words, which the script fetches itself. The script also checks:
  - one `RESOLVE_WORDS` per choice, and the marks' green outline and pencil badge (computed styles);
  - a whole choice with the switch OFF: no mark, no message to the background, no API request,
    nothing drawn;
  - an icon word and a Quick, Draw! word, each drawn and guessed; a no-match turn;
  - the popup's "Missed words", with Copy and Clear *(since T9.7 the page catches the copied text, so
    the check leaves the real clipboard alone; §7 says how that was verified)*;
  - nothing marked or sent during a Combination choice, and the no-match part listed as a turn word;
  - the About line's icon credits and its licence link.

## 10. Later
- Mark drawable words in Combination mode too: both rounds of the choice (§6).
