# AutoSketch

A Chrome/Edge extension that draws your skribbl.io word for you when it's your turn.
Switch it on or off from the toolbar popup or with `Alt+Shift+D`.

> Status: planning. Start with `CLAUDE.md`, then `docs/PRD.md`, `docs/specs/`, `docs/TASKS.md`.

## How it works (short)
1. Detects that you're the drawer and reads your word from the page.
2. Asks the AutoSketch API for a matching drawing from Google's Quick, Draw! dataset.
3. Draws it on the canvas with paced pointer input.

## Heads-up
Other players can report bots, and room owners can kick or ban. Check skribbl.io's rules before
using it in public rooms. AutoSketch is not affiliated with skribbl.io.

## Credits
Drawings: [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset)
by Google Creative Lab, licensed CC BY 4.0.
