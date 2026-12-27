# Spec 06 — Testing and release

## 1. Unit tests (Vitest)
`packages/shared`: `normalizeWord`, `resolveCategory`, `fitStrokes`, `rdpSimplify`, `planSchedule`;
from M11 also scene recipes, and `scripts/recipes` has tests of its own (spec 11 §12).
`apps/api`: route handlers (spec 04 §6).

## 2. Fake skribbl page (integration, Vitest + happy-dom or Playwright)
`apps/extension/test/fixtures/fake-skribbl.html` + `fake-game.ts`, written by us from spec 02
(**not** copied from skribbl.io). It must:
- Have the same selectors as spec 02 §1.
- Map pointer events to canvas pixels with the formula in spec 02 §3.
- Drop `pointermove` events < 11.1 ms apart and record accepted segments.
- Throw from `setPointerCapture` for unknown pointer ids, like a real browser.
- Expose helpers: `startMyTurn(word, seconds)`, `endTurn()`, `getSegments()` (the rest, such as the
  event log and trusted user input, are listed in `fake-game.ts`).
- *(v1.1, T8.4)* Have the choose phase of spec 07 §2: the canvas overlay, `offerWords(words,
  { combination })`, `pickWord(i)`, `pickSecond(i)` and `othersChoosing(name)`.
- *(v1.3, T10.3)* Have a chat box, and an Undo that takes off the last stroke. The user's drops, pastes
  and clicks come from `user-input.ts` beside it.
Tests:
1. Switch OFF → no events dispatched during a turn.
2. Switch ON → segments recorded; none dropped by the throttle; all inside the canvas.
3. Turn ends mid-drawing → stops within 50 ms, last event is `pointerup`.
4. Switch OFF mid-drawing → same as 3.
5. Trusted user pointerdown (simulated via a flag in the fake) → bot aborts.
6. No match → no events, status `no-match`.
7. *(v1.2, T9.2)* "Draw another" → the canvas is cleared once, then only the new drawing is on it;
   mid-drawing too, with the pointer released before the clear. The fake has the bar and the action
   buttons of spec 02 §6a, and its canvas's pixels follow what was drawn and cleared.
8. *(v1.3, T10.3)* A dropped or pasted image, for a word with no drawing: the list in spec 09 §10.
9. *(M11, T11.6–T11.7)* Rich drawings: the list in spec 11 §12. The fake has the game's 26 colors, and draws
   and fills pixel by pixel by the rules of spec 02 §5a, in code of its own.

**In a real browser** *(v1.3, T10.3)*: `pnpm --filter extension e2e:images` (about 20 s) builds the
extension and plays spec 09 §10's list on this page in a hidden Chrome, or Edge with
`E2E_CHANNEL=msedge`: real drops, pastes and clicks, and the popup's slider moved with the keyboard *(T10.4)*. Nothing leaves
the computer. *(T10.9)* `pnpm --filter extension e2e:check-skribbl` (about 5 s) tries the browser part of
the daily check (spec 10 §7a) on a page and a script of ours.

*(v1.3, planned)* The tests for served selectors and reports are listed in spec 10 §10, with what is
to be checked by hand.

## 3. Manual end-to-end checklist (before each release)
Use two Chrome profiles in a **private** skribbl.io room you create.
- [ ] Load unpacked build; switch defaults OFF; badge empty.
- [ ] Turn ON via popup; badge `ON`; pick an easy word (e.g. "cat") → drawing appears on the second profile.
- [ ] Shortcut toggles OFF mid-drawing → stops immediately; you can draw by hand.
- [ ] Word with no category → popup shows no-match; nothing drawn.
- [ ] Draw time 30 s → drawing still finishes.
- [ ] Natural speed looks slower; Fast finishes quickly.
- [ ] Resize the window mid-game → next strokes still land correctly.
- [ ] Extension OFF for a whole game → no console errors.
- [x] *(v1.1)* ON, choosing a word → the drawable choices are outlined in green with a pencil
  badge; picking one removes every mark; OFF → no marks, no request (spec 07).
- [x] *(v1.1)* An icon word (e.g. "lock") draws.
- [x] *(v1.1)* Combination mode: two drawable words → both drawn side by side; a pair with an
  undrawable word → no-match, nothing drawn.
- [x] *(v1.1)* A word with no drawing shows up in the popup's "Missed words"; Copy and Clear work.
- [x] *(v1.2)* "Draw another" shows in the bar on your turn only; a click clears the canvas for both
  players and draws a different picture, after the drawing and in the middle of it; a guess of the
  word is still taken.
- [x] *(v1.2)* A word with one drawing says "No other drawing". OFF → no button.
- [ ] *(v1.2)* `Alt+Shift+S` does the same as the button.
- [x] *(M11)* Rich (the default): a word is drawn in color, the same for both players, and no fill runs out.
- [x] *(M11)* Draw by hand in the middle of a rich drawing → it stops, and your line is a black brush line.
- [x] *(M11)* Simple → the black outline, as before.

*(T8.11, 2026-12-23)* The four v1.1 lines were ticked from `apps/extension/e2e/live-v11.ts`
(`pnpm --filter extension e2e:v11`). It plays them on the live site in Chrome, against a local API
built from this checkout. Two runs in a row passed every check (TASKS T8.11's notes). The other
lines are v1.0's and are still done by hand before each release.

*(T9.7, 2026-12-23)* Two of the v1.2 lines were ticked from `apps/extension/e2e/live-v12.ts`
(`pnpm --filter extension e2e:v12`), which works the same way (TASKS T9.7's notes). It compares both
players' canvases with the drawings the API serves. A script can't press a browser's shortcut: this one
fires the command itself, which draws another as it should, and checks that the popup shows the key the
browser gave. So the key's line stays open: press it once by hand.

*(T11.8, 2026-12-27)* The three M11 lines were ticked from live runs in Chrome, against a local API built from
this checkout. The first two are from `apps/extension/e2e/live-m11.ts` (`pnpm --filter extension e2e:m11`): two
games at once, each in a private room of its own, with a picture of the guesser's canvas after every drawing
in `e2e/out/m11/`. It works out each scene itself and compares it with both canvases, pixel by pixel. The
third is from the live checks of v1.1 and v1.2, which now play with Simple drawings, as they compare
outlines.
- **Two rooms asked for in the same second:** skribbl.io didn't make the second one. So the second game
  starts when the first one is running.
- **An advert can cover the lobby's buttons and the offered words,** or push them out of the window. The live
  checks press those from inside the page.

## 4. Release
1. Bump `version` in `apps/extension/package.json` (semver).
2. Zips (T7.3, 2026-12-22):
   - **For the stores:** `pnpm --filter extension zip:store` →
     `.output/autosketchextension-<version>-chrome-store.zip` and `-edge-store.zip`. These are the
     production build with no `key` in the manifest (spec 05 §1), checked by `scripts/check-build.ts`
     (permissions exactly as spec 05 §1, the production API, no `key`, under 300 KB). Use them for
     every store upload, first or update: the store item has its own key and ID, not ours.
   - **For a GitHub release:** `pnpm --filter extension zip` →
     `.output/autosketchextension-<version>-chrome.zip`, with the `key`, so a "Load unpacked"
     install has the fixed ID `kjeiofaemfnadmmfhlechlebgalpfkgc`.
3. Deploy the API: run `vercel --prod` from the **repository root**, not from `apps/api`. The Root
   Directory setting below already points Vercel at `apps/api`, and Vercel's docs say the CLI should
   not be run from the subdirectory in a monorepo. Set `ALLOWED_ORIGINS` to include the store extension ID.

   Vercel project settings (one-time; Project → Settings → Build and Deployment → Root Directory):
   - **Root Directory:** `apps/api`.
   - **Include files outside the root directory in the Build Step:** enabled. The API imports
     `packages/shared`, and the workspace files (`pnpm-workspace.yaml`, `pnpm-lock.yaml`) are at the repo root.
   - **Environment variable `ENABLE_EXPERIMENTAL_COREPACK=1`** (Settings → Environment Variables, for
     Production and Preview). With it, Vercel installs the exact pnpm named in the `packageManager` field of
     the repo-root `package.json` (`pnpm@12.21.0`). Without it, Vercel picks pnpm 9 or 10 from the lockfile's
     `lockfileVersion: '9.0'`, which is not the pnpm that wrote our lockfile (pnpm 12 adds a first YAML
     document that pins pnpm itself). Vercel labels Corepack support experimental. Keep `packageManager` in
     step with the pnpm the team uses.
   - Framework preset Next.js is detected automatically.
4. Chrome Web Store: developer account (one-time US$5), upload the store zip, privacy practices =
   "word sent to our API, nothing else", single purpose description, screenshots. Choose **Unlisted**
   if you only want to share with friends by link. The listing's text, icon, screenshots and
   suggested privacy answers are in `apps/extension/store/` (`listing.md`); the privacy policy URL
   is `https://auto-sketch.vercel.app/privacy` (spec 04 §4). The store zip has no `key` (step 2):
   developers report the dashboard rejects one with "key field is not allowed in manifest" on a new
   item. These are community reports in the Chromium extensions group, not official docs; check when
   you get there.
5. Edge Add-ons: the Edge store zip, the same listing, free account.
6. Fallback: attach the zip to a GitHub release with "Load unpacked" instructions.
7. **Before publishing:** read skribbl.io's terms and the stores' current policies; the store can reject or remove the listing.
