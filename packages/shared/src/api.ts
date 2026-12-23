// Contract of the AutoSketch API (docs/specs/04-backend-api.md).
import type { DataIndex } from "./data";
import type { QDDrawing } from "./drawing";

/** Which word-resolution rule found the category (spec 04 §3). */
export type MatchVia = "exact" | "alias" | "plural" | "compact" | "partial";

/** 200 body of `GET /api/v1/drawing` (spec 04 §4). */
export type DrawingResponse =
  | {
      matched: true;
      word: string;
      category: string;
      via: MatchVia;
      drawing: QDDrawing;
      attribution: string;
    }
  | { matched: false; word: string; reason: "no-category" }
  | { matched: false; reason: "unsupported-language" };

/**
 * 200 body of `GET /api/v1/drawing?all=1` (spec 04 §4): every drawing the category has (30), in
 * the data file's order, instead of one picked at random. The no-match bodies are the same.
 */
export type AllDrawingsResponse =
  | {
      matched: true;
      word: string;
      category: string;
      via: MatchVia;
      drawings: QDDrawing[];
      attribution: string;
    }
  | Extract<DrawingResponse, { matched: false }>;

/** 200 body of `GET /api/v1/categories` (spec 04 §4): index.json plus the alias keys. */
export type CategoriesResponse = DataIndex & {
  /** Words the alias table maps to a category, sorted. */
  aliases: string[];
};

/** Where a drawing comes from (spec 07 §5, spec 08 §5). */
export type SourceKind = "quickdraw" | "icons";

/** One word's answer from `GET /api/v1/resolve` (spec 04 §4, spec 07 §5): `word` is the entry as sent, trimmed. */
export type ResolveResult =
  | { word: string; drawable: true; source: "quickdraw"; category: string; via: MatchVia }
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

/** 200 body of `GET /api/health` (spec 04 §4), from the deployed `index.json`. */
export type HealthResponse = {
  ok: true;
  /** Categories with a data file. */
  categories: number;
  dataVersion: number;
  dataHash: string;
};
