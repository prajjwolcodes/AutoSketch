# AutoSketch

A Chrome, Edge and Brave extension that draws your skribbl.io word for you when it's your turn: as a small
scene in colour, or as a plain black outline if you prefer. Switch it on or off any time, from its
toolbar button or with `Alt+Shift+D`. Built by [prajjwolcodes](https://github.com/prajjwolcodes).

**See it draw:** [auto-sketch.vercel.app](https://auto-sketch.vercel.app)

![AutoSketch's popup over a skribbl.io game it has just drawn a fish in](apps/extension/store/screenshot-2-popup.png)

Some of what it draws:

![Six drawings: a house with a tree and the sun, a beach, a fish in the sea, a rocket among the stars, a campfire at night and a snowman](docs/images/gallery.png)

## Quick start

### To play

1. **Install it:** download the zip from [Releases](https://github.com/prajjwolcodes/AutoSketch/releases)
   and unzip it. Open `chrome://extensions`, turn on **Developer mode**, click **Load
   unpacked** and pick the unzipped folder. (More under [Install](#install).)
2. **Open** [skribbl.io](https://skribbl.io) and join a game.
3. **Switch it on:** press `Alt+Shift+D`. Its button shows a green **ON**.
4. **On your turn, pick a word** with a green outline. AutoSketch draws it for you.
5. **Switch it off** with `Alt+Shift+D` again, any time.

### To develop

You need [Node.js](https://nodejs.org) 22.12 or newer, pnpm (`npm install -g pnpm`) and Chrome.

```
git clone https://github.com/prajjwolcodes/AutoSketch.git
cd AutoSketch
pnpm install
pnpm --filter extension dev      # opens Chrome with AutoSketch loaded; it reloads when you save
```

- **Then play as above.** The extension uses the live API, so you don't need a server of your own.
- **To work on the API too:** start it with `pnpm --filter api dev`. Copy `apps/extension/.env.example` to
  `apps/extension/.env` and set `WXT_API_BASE=http://localhost:3001` in it.
- **Before you commit:** `pnpm -r test`, `pnpm -r typecheck` and `pnpm lint`.
- **More** under [Development](#development).

## Install

### From the store

AutoSketch isn't in the Chrome Web Store or Edge Add-ons yet. The links will be here once it is.

### From a zip

1. Download `autosketchextension-<version>-chrome.zip` from
   [Releases](https://github.com/prajjwolcodes/AutoSketch/releases) and unzip it. The same zip works in
   Edge and Brave.
2. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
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
`chrome://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`, Brave: `brave://extensions/shortcuts`), or click "(change)" in the
popup.

**Rich or Simple.** With the drawing style Rich, which it starts with, most words come as a scene in
the game's own colours: a yellow sun over grass, a fish in the sea. It looks at the canvas before
every fill, and leaves out one that would run over the picture. If time is short, it leaves out what
stands around the word first. A few words have no scene and stay outlines. With Simple, everything is
a black outline.

![The same cat twice: as a black outline with Simple, and coloured in a room with Rich](docs/images/simple-and-rich.png)

**Draw another.** If nobody can guess it, click "Draw another" above the canvas, or press
`Alt+Shift+S`. It clears the canvas, with anything you drew yourself, and draws a different picture of
the same word. For some words AutoSketch has only one picture; the button then says so.

![AutoSketch part-way through a sun over grass, with the "Draw another" button above the canvas](apps/extension/store/screenshot-1-drawing.png)

**The popup** shows what AutoSketch is doing ("Waiting for your turn…", "Drawing 'flower'…" with a
progress bar, "Drew 'flower'") and has its settings:
- **Drawing style:** Rich or Simple, as above.
- **Speed:** Fast, or Natural for a more hand-drawn pace.
- **Brush size:** Auto (chosen for the canvas), or one of the game's sizes.
- **Start delay:** how long to wait after your turn starts, picked at random between the two values
  (1–2.5 s at first).
- **Stop when I draw:** press on the canvas while it draws and it stops, so you can take over, with
  the black brush.
- **Image detail:** how much of an image that you give it is drawn (below): low, medium or high.

**What it can draw.** About 2,550 of the 3,700 words in skribbl.io's English list, with drawings
from Google's Quick, Draw! dataset and pictures from six open icon sets. With the usual 3 words to
choose from, about 97% of your turns offer at least one it can draw. While you choose, it outlines
those in green, with a small pencil badge; you still pick the word yourself.

![Choosing a word: those that AutoSketch can draw have a green outline](apps/extension/store/screenshot-4-choose.png)

- **Combination mode** (two words joined by "+"): it draws both side by side, the first on the
  left, if it can draw both. With Rich they are coloured, without a scene around them. It doesn't mark
  words while you choose in this mode.
- The popup's "Missed words" lists the words it couldn't draw.

**No drawing for your word?** A note above the canvas says so. Drop an image anywhere on the page, or
copy one and press `Ctrl+V` (Mac: `⌘V`), and AutoSketch draws its outline. That works with PNG, JPEG,
WebP, GIF, BMP and SVG images of up to 20 MB and 50 megapixels. The image stays in your browser. If
you have drawn something yourself by then, AutoSketch asks before it replaces it.

![The word is "detergent", and AutoSketch has drawn the outline of a dropped picture of a bottle](apps/extension/store/screenshot-5-image.png)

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
you're drawing, to get a drawing. It also asks the server whether the drawings have changed; that
request says nothing about you or your game. While it's off it sends nothing. An image that you drop
or paste stays in your browser, and so does the list of words it couldn't draw (the popup's "Missed
words"). The server uses your IP address only to limit requests to 60 a minute, and deletes it within
60 seconds. No accounts, no analytics. The full statement is at <https://auto-sketch.vercel.app/privacy>.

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
(`scripts/icons`) and the scene recipes (`scripts/recipes`). How each part works is in
[`docs/specs/`](docs/specs/); start with [the architecture](docs/specs/01-architecture.md).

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
pnpm --filter extension e2e:m11       # rich drawings live: two rooms, screenshots (needs an API with the scenes)
pnpm --filter extension store-shots   # the screenshots for the store and this page, on skribbl.io
pnpm --filter recipes gallery         # this page's pictures of drawings, and the website's scenes
pnpm --filter extension e2e:images    # dropped and pasted images, on a fake page in a hidden Chrome
pnpm --filter extension check:skribbl # is skribbl.io still the page AutoSketch knows? (GitHub runs it daily)
pnpm --filter icons coverage          # how many skribbl.io words can be drawn (docs/reports/)
pnpm --filter icons review            # review icon matches at http://127.0.0.1:3200 (writes review/deny.json)
pnpm --filter icons preview           # the same page as a file, scripts/icons/out/preview.html
pnpm --filter recipes build-data      # make the scene data that the API serves (spec 11)
pnpm --filter recipes review          # review the scenes' colours at http://127.0.0.1:3201
pnpm --filter quickdraw review        # review the doodles for rude ones at http://127.0.0.1:3202
```

Store listing text and images: [`apps/extension/store/`](apps/extension/store/).

## Licence

The code is under the [MIT licence](LICENSE). The drawings and icons keep their own licences, listed under
[Credits](#credits).
