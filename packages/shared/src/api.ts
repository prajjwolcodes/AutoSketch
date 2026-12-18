// Contract of the AutoSketch API (docs/specs/04-backend-api.md).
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

/** 400 body of `GET /api/v1/drawing` (spec 04 §4). */
export type ApiError = { error: "missing-word" | "word-too-long" };

/** 200 body of `GET /api/health` (spec 04 §4), from the deployed `index.json`. */
export type HealthResponse = {
  ok: true;
  /** Categories with a data file. */
  categories: number;
  dataVersion: number;
  dataHash: string;
};
