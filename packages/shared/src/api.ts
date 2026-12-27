// Contract of the AutoSketch API (docs/specs/04-backend-api.md).
import type { DataIndex, IconSetInfo, SceneParts } from "./data";
import type { QDDrawing } from "./drawing";
import type { Recipe } from "./scene/recipe";

/** Which Quick, Draw! rule found the category (spec 04 §3). */
export type QuickDrawVia = "exact" | "alias" | "plural" | "compact" | "partial";

/** How an icon matched: by its key, or through the alias file's `icons` *(v1.2)* (spec 04 §3). */
export type IconVia = "icon" | "icon-alias";

/** How a word was matched: a Quick, Draw! rule, or an icon (spec 08 §2). */
export type MatchVia = QuickDrawVia | IconVia;

/**
 * An icon word's `category`: `icons:<key>`, kept apart from Quick, Draw!'s names (spec 08 §5).
 * The prefix is `ICON_CATEGORY_PREFIX` in `words/resolve.ts`.
 */
export type IconCategory = `icons:${string}`;

/** Where a drawing comes from (spec 07 §5, spec 08 §5). */
export type SourceKind = "quickdraw" | "icons";

/** An icon drawing's set, for its credit (spec 08 §5–6). */
export type IconSetAttribution = Pick<
  IconSetInfo,
  "prefix" | "name" | "author" | "licence" | "licenceUrl"
>;

/**
 * What a match says about its drawing, by source. `attribution` stays a top-level string for
 * every source, so v1.0 copies of the extension keep working (spec 08 §5).
 */
export type MatchedFields = { matched: true; word: string; attribution: string } & (
  | { source: "quickdraw"; category: string; via: QuickDrawVia }
  | { source: "icons"; category: IconCategory; via: IconVia; set: IconSetAttribution }
);

/** 200 body of `GET /api/v1/drawing` (spec 04 §4). */
export type DrawingResponse =
  | (MatchedFields & { drawing: QDDrawing })
  | { matched: false; word: string; reason: "no-category" }
  | { matched: false; reason: "unsupported-language" };

/** A further picture of an icon word, with its own set's credit (v1.2, spec 04 §4). */
export type OtherDrawing = { drawing: QDDrawing; attribution: string; set: IconSetAttribution };

/**
 * 200 body of `GET /api/v1/drawing?all=1` (spec 04 §4): every drawing the category has (30), in
 * the data file's order, instead of one picked at random. The no-match bodies are the same.
 *
 * An icon word's `drawings` holds its first one only. The rest are in `others` *(v1.2)*, left out
 * when there are none: extensions up to 0.2.0 pick at random from `drawings`, and must keep
 * getting the first.
 */
export type AllDrawingsResponse =
  | (MatchedFields & { drawings: QDDrawing[]; others?: OtherDrawing[]; scenes?: WordScenes })
  | Extract<DrawingResponse, { matched: false }>;

/**
 * With `scene=1` *(M11, spec 11 §11)*: the word's recipes, and what they need besides its own drawings.
 * Left out if it has none.
 */
export type WordScenes = { byHand: Recipe[]; byRule: Recipe[]; parts: SceneParts };

/** 200 body of `GET /api/v1/categories` (spec 04 §4): index.json plus the alias keys. */
export type CategoriesResponse = DataIndex & {
  /** Words the alias table maps to a category, sorted. */
  aliases: string[];
};

/** One word's answer from `GET /api/v1/resolve` (spec 04 §4, spec 07 §5): `word` is the entry as sent, trimmed. */
export type ResolveResult =
  | { word: string; drawable: true; source: "quickdraw"; category: string; via: QuickDrawVia }
  | { word: string; drawable: true; source: "icons"; category: IconCategory; via: IconVia }
  | { word: string; drawable: false; source: null };

/** 200 body of `GET /api/v1/resolve`: one result per entry, in order, duplicates included. */
export type ResolveResponse =
  | { results: ResolveResult[] }
  | { results: Extract<ResolveResult, { drawable: false }>[]; reason: "unsupported-language" };

/**
 * Error body: 400 from `GET /api/v1/drawing` (`missing-word`, `word-too-long`) and
 * `GET /api/v1/resolve` (`missing-words`, `too-many-words`, `word-too-long`); 429 from any
 * `/api/*` route (spec 04 §4).
 */
export type ApiError = {
  error: "missing-word" | "missing-words" | "too-many-words" | "word-too-long" | "rate-limited";
};

/** 200 body of `GET /api/health` (spec 04 §4), from the deployed `index.json` files. */
export type HealthResponse = {
  ok: true;
  /** Categories with a data file. */
  categories: number;
  dataVersion: number;
  dataHash: string;
  /** Served icon keys (spec 08 §5). */
  icons: number;
  iconsVersion: number;
  iconsHash: string;
  /** Words with a recipe (spec 11 §11) *(M11)*. */
  scenes: number;
  scenesVersion: number;
  scenesHash: string;
};
