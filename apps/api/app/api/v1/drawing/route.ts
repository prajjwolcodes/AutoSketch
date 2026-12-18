// GET /api/v1/drawing?word=<string>&lang=en (docs/specs/04-backend-api.md §4).
import { resolveCategory, type ApiError, type DrawingResponse } from "@autosketch/shared";
import {
  aliases,
  categories,
  loadCategory,
  MAX_WORD_LENGTH,
  pickDrawing,
} from "../../../../lib/drawings";

/** A random pick, so CDN caching stays short. */
const CACHED = { "Cache-Control": "public, s-maxage=60" };

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const word = params.get("word");
  if (word === null || word.trim() === "") return badRequest("missing-word");
  if ([...word].length > MAX_WORD_LENGTH) return badRequest("word-too-long");

  // English in any region: "en", "en-US", "en-GB", … (case-insensitive).
  const lang = (params.get("lang") ?? "en").toLowerCase();
  if (lang !== "en" && !lang.startsWith("en-")) {
    return ok({ matched: false, reason: "unsupported-language" });
  }

  const match = resolveCategory(word, categories, aliases);
  if (match === null) return ok({ matched: false, word, reason: "no-category" });

  const data = await loadCategory(match.category);
  return ok({
    matched: true,
    word,
    category: match.category,
    via: match.via,
    drawing: pickDrawing(data),
    attribution: data.attribution,
  });
}

function ok(body: DrawingResponse): Response {
  return Response.json(body, { headers: CACHED });
}

function badRequest(error: ApiError["error"]): Response {
  const body: ApiError = { error };
  return Response.json(body, { status: 400, headers: { "Cache-Control": "no-store" } });
}
