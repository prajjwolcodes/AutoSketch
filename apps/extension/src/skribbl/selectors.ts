// Every skribbl.io DOM selector and game constant the extension relies on, and the only place
// allowed to hard-code one (CLAUDE.md). Source: observed behavior in
// docs/specs/02-skribbl-integration.md. When skribbl.io changes its markup, fix it here and in
// spec 02 together; selectors.test.ts fails if the two disagree.

/** Spec 02 §1, one entry per table row, same names and order. */
export const SELECTORS = {
  /** Has `TOOLBAR_HIDDEN_CLASS` whenever you are NOT the drawer. */
  wrapper: "#game-wrapper",
  /** Holds `wordDescription` and `wordText`; the turn detector observes it (§2), the self-check needs it (§8). */
  wordContainer: "#game-word",
  /** "DRAW THIS" for the drawer. The text is translated: never match on it. */
  wordDescription: "#game-word .description",
  /** The word; displayed (`display` not `none`) only for the drawer. */
  wordText: "#game-word .word",
  /** The drawing canvas. Read its `width`/`height` at runtime; they are not fixed. */
  canvas: "#game-canvas canvas",
  /** Seconds left in the current phase. */
  clock: "#game-clock .text",
  /** The bar above the canvas, for our "Draw another" button (§6a, spec 05 §5). */
  gameBar: "#game-bar",
  toolbar: "#game-toolbar",
  /** In `TOOL_INDEX` order. */
  tools: "#game-toolbar .toolbar-group-tools .tool",
  /** Palette swatches; find black by computed `backgroundColor` (`BLACK`), not by position. */
  colors: "#game-toolbar .colors .color",
  /** In `BRUSH_SIZES` order. */
  sizes: "#game-toolbar .sizes .size",
  /** In `ACTION_INDEX` order (§6a). */
  actions: "#game-toolbar .toolbar-group-actions .tool",
  /** Displayed (`display: flex`) while in a room. */
  gameRoot: "#game",
  /** The words offered to the drawer (spec 07 §2). Always in the page; displayed only with class `show`. */
  wordChoices: "#game-canvas .overlay-content .words",
  /** One offered word; its text is the word. Read and marked (spec 07 §4), never clicked. */
  wordChoice: "#game-canvas .overlay-content .words .word",
} as const;

export type SelectorName = keyof typeof SELECTORS;

/**
 * Home screen and private-room lobby (spec 02 §9, one entry per table row, same order). Only the
 * live tests (`e2e/live-smoke.ts`, `e2e/live-v11.ts`) use these, to set up a game; the extension
 * acts only during your turn and never touches them.
 */
export const LOBBY_SELECTORS = {
  nameInput: "input.input-name",
  play: "button.button-play",
  createRoom: "button.button-create",
  /** Its `value` is the room's invite URL. */
  inviteLink: "#input-invite",
  startGame: "#button-start-game",
  /** The words offered to the drawer, in the canvas overlay, during the choose phase. */
  wordChoice: "#game-canvas .words .word",
  /** Lobby textarea, for the room's creator: at least 10 words, separated by commas. */
  customWords: "#item-settings-customwords",
  /** Lobby checkbox "Use custom words only". */
  customWordsOnly: "#item-settings-customwordsonly",
  /** Lobby select "Rounds", values "2" to "10" (T8.11). */
  rounds: "#item-settings-rounds",
  /** Lobby select "Drawtime", in seconds, values "15" to "240" (T8.11). */
  drawTime: "#item-settings-drawtime",
  /** Lobby select "Word Mode", values in `WORD_MODES` (T8.11). */
  wordMode: "#item-settings-mode",
  /** Lobby select "Word Count", values "1" to "5" (T8.11). */
  wordCount: "#item-settings-wordcount",
  /** The chat box; a guess is typed here and sent with Enter. */
  chatInput: "#game-chat .chat-form input",
  /** The chat column, messages and box (T8.11): a right guess shows as "<name> guessed the word!". */
  chat: "#game-chat",
  /** Store screenshots only (T7.3): the page's frames, where its third-party ads load. */
  adFrames: "iframe",
} as const;

/** The values of `LOBBY_SELECTORS.wordMode`'s options (spec 02 §9; live smoke test only). */
export const WORD_MODES = { normal: "0", hidden: "1", combination: "2" } as const;

/** The pages our content scripts run on (spec 05 §1). */
export const SKRIBBL_MATCHES = ["https://skribbl.io/*"] as const;

/** On `wrapper` except while you are drawing; the game re-adds it on every state change (spec 02 §2). */
export const TOOLBAR_HIDDEN_CLASS = "toolbar-hidden";

/** Position of each tool among the `tools` elements (spec 02 §1). */
export const TOOL_INDEX = { brush: 0, fill: 1 } as const;

/** Position of each action among the `actions` elements (spec 02 §1, §6a). */
export const ACTION_INDEX = { undo: 0, clear: 1 } as const;

/** Brush presets in the order of the `sizes` elements, smallest first (spec 02 §1). */
export const BRUSH_SIZES = [4, 10, 20, 32, 40] as const;

/** Computed `backgroundColor` of the black swatch (spec 02 §6). */
export const BLACK = "rgb(0, 0, 0)";

/** The event type each toolbar control reacts to (spec 02 §1). Colors take `button: 0` for primary. */
export const TOOLBAR_EVENTS = {
  tool: "click",
  color: "pointerdown",
  size: "click",
  action: "click",
} as const;

/** The game drops a `pointermove` sooner than this after the last one it accepted (spec 02 §4). */
export const GAME_MOVE_THROTTLE_MS = 1000 / 90;

/** Joins the drawer's two words in Combination mode, no spaces around it: "eye+baseball bat" (spec 02 §2). */
export const COMBINATION_JOINER = "+";
