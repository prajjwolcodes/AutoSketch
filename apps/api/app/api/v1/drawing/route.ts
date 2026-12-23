// GET /api/v1/drawing?word=<string>&lang=en[&all=1] (docs/specs/04-backend-api.md §4).
import {
  resolveCategory,
  type AllDrawingsResponse,
  type ApiError,
  type DrawingResponse,
} from "@autosketch/shared";
import {
  aliases,
  allDrawings,
  categories,
  COMBINATION_JOINER,
  loadCategory,
  MAX_WORD_LENGTH,
  pickDrawing,
} from "../../../../lib/drawings";

/** A random pick, so CDN caching stays short. */
const ONE_PICK = { "Cache-Control": "public, s-maxage=60" };
/** `all=1` answers change only with a deploy. */
const ALL = { "Cache-Control": "public, s-maxage=86400" };

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const word = params.get("word");
  if (word === null || word.trim() === "") return badRequest("missing-word");
  if ([...word].length > MAX_WORD_LENGTH) return badRequest("word-too-long");
  // Only the exact value 1; anything else gets one drawing, as before.
  const all = params.get("all") === "1";
  const ok = (body: DrawingResponse | AllDrawingsResponse) =>
    Response.json(body, { headers: all ? ALL : ONE_PICK });

  // English in any region: "en", "en-US", "en-GB", … (case-insensitive).
  const lang = (params.get("lang") ?? "en").toLowerCase();
  if (lang !== "en" && !lang.startsWith("en-")) {
    return ok({ matched: false, reason: "unsupported-language" });
  }

  // Checked on the word as sent, before normalizing would drop the "+".
  const match = word.includes(COMBINATION_JOINER)
    ? null
    : resolveCategory(word, categories, aliases);
  if (match === null) return ok({ matched: false, word, reason: "no-category" });

  const data = await loadCategory(match.category);
  const found = { matched: true, word, category: match.category, via: match.via } as const;
  return all
    ? ok({ ...found, drawings: allDrawings(data), attribution: data.attribution })
    : ok({ ...found, drawing: pickDrawing(data), attribution: data.attribution });
}

function badRequest(error: ApiError["error"]): Response {
  const body: ApiError = { error };
  return Response.json(body, { status: 400, headers: { "Cache-Control": "no-store" } });
}
