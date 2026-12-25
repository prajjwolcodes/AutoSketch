# AutoSketch

A Chrome and Edge extension that draws your skribbl.io word for you when it's your turn.
Switch it on or off any time, from its toolbar button or with `Alt+Shift+D`.

![AutoSketch's popup over a skribbl.io game it has just drawn "flower" in](apps/extension/store/screenshot-2-popup.png)

## Install

### From the store

AutoSketch isn't in the Chrome Web Store or Edge Add-ons yet. The links will be here once it is.

### From a zip

1. Download `autosketchextension-<version>-chrome.zip` from this project's GitHub releases and unzip
   it. The same zip works in Edge.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Turn on **Developer mode** (top right in Chrome, left sidebar in Edge).
4. Click **Load unpacked** and pick the unzipped folder.
5. Pin AutoSketch from the puzzle-piece menu, so its button stays in the toolbar.

An extension installed this way doesn't update itself. For a new version, download the new zip,
unzip it over the old folder, and click the reload arrow on AutoSketch's card.

## Use

1. Open [skribbl.io](https://skribbl.io) and join or create a game.
2. Turn AutoSketch on: click its toolbar button and flip the switch, or press `Alt+Shift+D`. The
   button shows a green **ON** badge while it's on.
3. When it's your turn and you've picked a word, AutoSketch waits a moment, then draws it.

**The switch.** AutoSketch starts off, and while it's off it does nothing on skribbl.io. Turn it off
at any time, even in the middle of a drawing: it stops at once. To change the shortcuts, open
`chrome://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`), or click "(change)" in the
popup.

**Draw another.** If nobody can guess it, click "Draw another" above the canvas, or press
`Alt+Shift+S`. It clears the canvas, with anything you drew yourself, and draws a different picture of
the same word. For some words AutoSketch has only one picture; the button then says so.

**The popup** shows what AutoSketch is doing ("Waiting for your turn…", "Drawing 'flower'…" with a
progress bar, "Drew 'flower'") and has its settings:
- **Speed:** Fast, or Natural for a more hand-drawn pace.
- **Brush size:** Auto (chosen for the canvas), or one of the game's sizes.
- **Start delay:** how long to wait after your turn starts, picked at random between the two values
  (1–2.5 s at first).
- **Stop when I draw:** press on the canvas while it draws and it stops, so you can take over.

**What it can draw.** About 2,550 of the 3,700 words in skribbl.io's English list, with drawings
from Google's Quick, Draw! dataset and pictures from six open icon sets. With the usual 3 words to
choose from, about 97% of your turns offer at least one it can draw. While you choose, it outlines
those in green, with a small pencil badge; you still pick the word yourself.
- **Combination mode** (two words joined by "+"): it draws both side by side, the first on the
  left, if it can draw both. It doesn't mark words while you choose in this mode.
- For any other word the popup says "No drawing for '…'. You'll have to draw this one." The
  popup's "Missed words" lists the words it couldn't draw.

Switched on in the middle of your turn, it draws only if the canvas is still
blank and at least 10 seconds are left; otherwise it waits for your next turn.

## Risks

- **Other players can tell.** They can vote to kick, and report, players they think are bots.
- **skribbl.io may block it,** or change its page so that AutoSketch stops working until it is
  updated. The popup then says "skribbl.io changed — AutoSketch needs an update", and AutoSketch
  doesn't draw.
- **Check skribbl.io's rules.** Use AutoSketch where the other players are fine with it, such as a
  private room with friends.

## Privacy

AutoSketch sends only two things, to its own server (`auto-sketch.vercel.app`), and only while it's
on: the 1–5 words you're offered while you choose, to mark the ones it can draw, and the word
you're drawing, to get a drawing. While it's off it sends nothing. The list of words it couldn't
draw (the popup's "Missed words") stays on your device. The server uses your
IP address only to limit requests to 60 a minute, and deletes it within 60 seconds. No accounts, no
analytics. The full statement is at <https://auto-sketch.vercel.app/privacy>.

## Credits

Drawings: the [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset) by
Google Creative Lab, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Icons, traced into drawings for words Quick, Draw! doesn't have:
- [Tabler Icons](https://github.com/tabler/tabler-icons) by Paweł Kuna, MIT;
- [Lucide](https://github.com/lucide-icons/lucide) by Lucide Contributors, ISC (its Feather-derived
  icons: MIT, Cole Bemis);
- [Phosphor](https://github.com/phosphor-icons/core) by Phosphor Icons, MIT;
- [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (its high-contrast emoji) by Microsoft
  Corporation, MIT;
- [Material Design Icons](https://github.com/Templarian/MaterialDesign) by Pictogrammers,
  Apache 2.0;
- [Game Icons](https://game-icons.net) by Delapouite, Lorc and 32 other artists, used under
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), or CC0 for three of them.

They were changed: traced as lines, scaled and simplified. Their licence texts, and each Game Icons
artist by name with how many of their icons are used, are in
[`apps/api/public/data/icons/NOTICE.txt`](apps/api/public/data/icons/NOTICE.txt), served at
<https://auto-sketch.vercel.app/data/icons/NOTICE.txt>.

AutoSketch is not affiliated with skribbl.io or Google.

## Development

A pnpm monorepo: the extension (`apps/extension`, WXT + TypeScript), the API on Vercel (`apps/api`,
Next.js), shared code (`packages/shared`), the data pipeline (`scripts/quickdraw`), the icon pipeline
(`scripts/icons`) and the scene recipes (`scripts/recipes`, a prototype). Start with
[`CLAUDE.md`](CLAUDE.md), then [`docs/PRD.md`](docs/PRD.md), [`docs/specs/`](docs/specs/) and
[`docs/TASKS.md`](docs/TASKS.md).

```
pnpm install
pnpm -r test                          # all tests
pnpm -r typecheck
pnpm --filter extension dev           # Chrome with the extension loaded (dev:edge for Edge)
pnpm --filter api dev                 # the API on http://localhost:3001
pnpm --filter extension zip           # zips for a GitHub release (fixed extension ID)
pnpm --filter extension zip:store     # zips for the stores (no key), checked against spec 05 §1
pnpm --filter extension e2e:live      # one real turn on skribbl.io in a private room
pnpm --filter extension e2e:v11       # v1.1's live check: marks, icon and Combination turns (needs an API with icons)
pnpm --filter extension e2e:v12       # v1.2's live check: "Draw another" (needs an API with v1.2's icons)
pnpm --filter extension e2e:images    # dropped and pasted images, on a fake page in a hidden Chrome
pnpm --filter extension check:skribbl # is skribbl.io still the page AutoSketch knows? (GitHub runs it daily)
pnpm --filter icons coverage          # how many skribbl.io words can be drawn (docs/reports/)
pnpm --filter icons review            # review icon matches at http://127.0.0.1:3200 (writes review/deny.json)
pnpm --filter icons preview           # the same page as a file, scripts/icons/out/preview.html
pnpm --filter quickdraw review        # review the doodles for rude ones at http://127.0.0.1:3202
```

Store listing text and images: [`apps/extension/store/`](apps/extension/store/).
