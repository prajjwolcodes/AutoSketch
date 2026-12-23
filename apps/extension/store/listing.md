# Store listing (T7.3; updated for 0.2.0 in T8.12, for 0.3.0 in T9.8)

Text and images for the Chrome Web Store and Edge Add-ons listings (spec 06 §4). Nothing here is
uploaded automatically. Check each store's current form when you fill it in; field names change.

## Files

| File | What it is |
|---|---|
| `icon-128.png` | Store icon, 128×128: the artwork at 96×96 inside 16 px of transparent padding, as the Chrome Web Store asks. Made by `pnpm --filter extension icons`. |
| `screenshot-1-drawing.png` | 1280×800. Your turn: AutoSketch part-way through drawing "flower". |
| `screenshot-2-popup.png` | 1280×800. The finished drawing, with the popup open: the switch, speed, brush size, start delay, stop when I draw. |
| `screenshot-3-welcome.png` | 1280×800. The welcome page: the switch, the shortcut, and the warning about bots. |
| Upload zip | `.output/autosketchextension-<version>-chrome-store.zip` (and `-edge-store.zip`) from `pnpm --filter extension zip:store`. They have no `key` in the manifest; the store gives the item its own. |

The screenshots come from the live smoke test in a private room with two test players:
`E2E_STORE_SHOTS=1 pnpm --filter extension e2e:live`. The test hides the page's ad frames first, so no
third-party ad is in them. The popup in screenshot 2 is the real popup page, laid over the game
where it opens.

*(T8.12, T9.8, 2026-12-23)* Screenshot 3 was retaken for 0.2.0 and again for 0.3.0 on its own: the
production build's welcome page in Chrome at 1280×800, scaled to fit 800 px high as the live test does.
Screenshots 1 and 2 are v1.0's: what they show is still true, but the "Draw another" button (0.3.0) and
the popup's newer lines aren't in them.

## Name

AutoSketch

## Summary (short description; the manifest's `description`, 132 characters at most)

Draws your skribbl.io word for you. Switch it on or off any time.

## Description

AutoSketch draws your word for you on skribbl.io.

When it's your turn to draw, AutoSketch reads the word, finds a matching sketch from Google's
Quick, Draw! collection and open icon sets, and draws it on the canvas, stroke by stroke, in time
for the others to guess.

• On or off any time: click the toolbar button, or press Alt+Shift+D. The button shows a green ON
badge while it's on. It starts off, and while it's off it does nothing on the page.
• Can draw about 2,550 of skribbl.io's 3,700 words: cats, bicycles, houses and the sun, and with
open icons things like a lock, a rocking chair or a cable car. For other words it tells you to draw
that one yourself.
• With 3 words to choose from, about 97% of your turns offer one it can draw. While you choose, it
outlines those in green. You still pick the word.
• Draw another: if nobody can guess it, one click above the canvas, or Alt+Shift+S, clears it and
draws a different picture of the word, if there is one.
• Combination mode: it draws both words side by side when it can draw both.
• Speed: Fast, or Natural for a more hand-drawn pace.
• Brush size: Auto, or one of the game's sizes.
• Start delay: it waits a moment after your turn starts before drawing.
• Stop when I draw: press on the canvas while it draws and it stops, so you can take over.

Before you use it
Other players can vote to kick, and report, players they think are bots, and skribbl.io may block
tools like this one. Check skribbl.io's rules, and use AutoSketch where the other players are fine
with it, such as a private room with friends.

Privacy
AutoSketch sends only the words you are offered and the word you are drawing, to its own server,
to mark the ones it can draw and to get a drawing, and only while it's on. No accounts, no
analytics. Details: https://auto-sketch.vercel.app/privacy

Drawings from the Quick, Draw! dataset by Google Creative Lab, used under CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/), and from the open icon sets Tabler Icons (MIT),
Lucide (ISC), Phosphor (MIT), Fluent Emoji High Contrast (MIT), Material Design Icons (Apache 2.0) and
Game Icons by Delapouite, Lorc and 32 others (CC BY 3.0). Licences, and every artist by name:
https://auto-sketch.vercel.app/data/icons/NOTICE.txt.
AutoSketch is not affiliated with skribbl.io or Google.

## Category and language

- Category: a games or fun category (the Chrome Web Store's list changes; pick the closest).
- Language: English.

## Privacy practices (Chrome Web Store "Privacy" tab; suggested answers)

- **Single purpose:** Draws the word on skribbl.io for the player whose turn it is, when the user has
  switched it on.
- **Permission `storage`:** Keeps the user's settings (on or off, speed, brush size, start delay,
  stop when I draw); the current status, fetched drawings and which offered words are drawable,
  for the browser session; and a local list of up to 100 words it couldn't draw, which never
  leaves the device.
- **Host permission `https://skribbl.io/*`:** The content scripts run on skribbl.io to see when it is
  the user's turn, read the word, and draw it on the game's canvas; and, while the user chooses a
  word, read the words offered and outline the ones it can draw.
- **Host permission `https://auto-sketch.vercel.app/*`:** The extension's own server, which returns a
  drawing for a word, and says which offered words it has drawings for.
- **Remote code:** No. All code is in the package; the server returns drawing data (JSON), not code.
- **Data collected:** Website content: the words offered to the user and the word being drawn, read
  from the page and sent to the extension's server, only while the switch is on: the offered words
  to find which ones can be drawn, the word being drawn to fetch its drawing. Nothing else. The server also sees the user's IP address,
  as any web request does, and keeps it in a rate-limit counter for at most 60 seconds; the privacy
  page says so.
- **Certifications:** not sold to third parties; not used or transferred for purposes unrelated to
  the single purpose; not used to determine creditworthiness or for lending.
- **Privacy policy URL:** https://auto-sketch.vercel.app/privacy

## Visibility

Unlisted first (spec 06 §4): only people with the link can find it.
