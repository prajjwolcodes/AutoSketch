# Spec 07 — Word choices: highlight what AutoSketch can draw; missed words

*Status: draft for review, 2026-12-22 (M8, v1.1). Nothing here is built yet.*

While you choose your word, AutoSketch outlines in green the words it can draw, with a small
pencil badge. **You still click**: the extension never picks a word (PRD §3 keeps auto-picking a
non-goal). It also keeps a local list of the words it couldn't draw, so the alias table can grow.

Observed on the live site on 2026-12-22 with a throwaway Playwright probe (two players in a private
room, Chrome; Normal mode with 3 words, Combination mode with 5), and read from the game's code
(`game.js`). Behavior only, as in spec 02; **don't copy their code.**

## Decisions for review
1. **Offered words leave the browser.** While the switch is ON, the 1–5 words you're offered go to
   our API. Until now only the word being drawn did (PRD NFR6). The privacy page, the store's
   privacy answers and the PRD change with this (§8).
2. **Combination mode is skipped**, for the highlight and for the turn. The turn part fixes a v1 bug
   found live: v1 draws a **bat** (the animal) for "eye+baseball bat" (§6).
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
  selector is written twice. `#22c55e` is the badge green of spec 05 §3.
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
- **400** (`Cache-Control: no-store`, type `ApiError`), checked in this order:
  - `{ "error": "missing-words" }`: no non-empty entry;
  - `{ "error": "too-many-words" }`: more than **10** entries (the game offers at most 5);
  - `{ "error": "word-too-long" }`: an entry over 64 Unicode characters.
- **`lang`:** as for `/api/v1/drawing`. Not English → 200 with every result
  `{ word, drawable: false, source: null }` and a top-level `"reason": "unsupported-language"`.
- **Resolution:** each word is resolved exactly as `/api/v1/drawing` would resolve it: spec 04 §3,
  the icon rules of spec 08 §2 once icons ship, and the Combination rule (§6). No drawing file is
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
- **Choice:** skipped (§3). No request, no mark.
- **Turn:** the drawer's word is `first+second` (§2). v1 normalizes the `+` away and joins the words
  ("eye+baseball bat" → "eyebaseball bat"), and rule 5 then matches the last word. Checked with the
  real `resolveCategory` and the committed data on 2026-12-22:
  - "eye+baseball bat" → **bat** (the animal);
  - "cloud+London Eye" → **eye**.

  The other four pairs tried matched nothing. **Fix (T8.2):**
  - **Content script:** a turn whose word contains `+` gets status `no-match` ("No drawing for
    'eye+baseball bat'…"), with no request and no missed-word entry.
  - **API:** a `word` that contains `+` (before normalizing) never matches, in `/drawing` and
    `/resolve`. That also protects copies of v1.0, which send the word as it is.

  A custom word with a `+` in it ("C++") is treated the same. It matches nothing today anyway.

## 7. Missed words (local)
The words AutoSketch couldn't draw, kept on this device only, so you can grow
`apps/api/data/aliases.json` from real games.
- **What counts:**
  - your turn's word, when `GET_DRAWING` answers no-match (`no-category`);
  - an offered word that `/resolve` says isn't drawable.

  Not counted:
  - errors;
  - `unsupported-language`;
  - Combination words (§6);
  - anything while the switch is OFF (no requests are made then).
- **Where:**
  - `chrome.storage.local` under `missed-words`, as
    `{ version: 1, words: { word, count, lastAt, turn }[] }`, newest first;
  - `turn` is true once the word has come up as a word you had to draw.
  - The background is the only writer (`src/background/missed.ts`), and its writes run one after
    another, like the settings writes (spec 01).
- **De-duplicated** by `normalizeWord`. A repeat moves the entry to the front, adds 1 to `count`,
  keeps the newest spelling and sets `turn` if this one was a turn.
- **At most 100 entries;** the oldest goes. About 6 KB.
- **Popup** (spec 05 §2): a collapsed **"Missed words (N)"** section (`<details>`) below the
  settings.
  - Newest first; each word with `×count` when above 1, and a dot when it came up on your turn.
  - **Copy:** copies the words, one per line, with `navigator.clipboard.writeText` from the click.
    To verify in T8.6: Chrome should allow this in the popup without the `clipboardWrite`
    permission. If it doesn't, show the words in a read-only textarea to select instead, since a
    new permission needs a spec change first.
  - **Clear:** empties the list.
  - Hidden when the list is empty.
- **Privacy:** never sent anywhere. The /privacy page says it exists and stays local.

## 8. Privacy and scope changes (land with T8.7)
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
- **Missed words:** de-duplication, order, the 100 cap, the `turn` flag; nothing written for
  errors, Combination or OFF; the popup section (list, copy, clear, hidden when empty).
- **Live** (`e2e/live-smoke.ts`, T8.11): with custom words mixing drawable and undrawable ones, B's
  offered words are marked as expected before the pick, the screenshot shows it, and no mark is left
  after the pick. Then a Combination-mode turn gets `no-match` and draws nothing.
