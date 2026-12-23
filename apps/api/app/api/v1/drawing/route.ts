// GET /api/v1/drawing?word=<string>&lang=en[&all=1] (docs/specs/04-backend-api.md §4).
import type { AllDrawingsResponse, DrawingResponse } from "@autosketch/shared";
import { allDrawings, loadCategory, pickDrawing } from "../../../../lib/drawings";
import { badRequest, isEnglish, matchWord, tooLong } from "../../../../lib/words";

/** A random pick, so CDN caching stays short. */
const ONE_PICK = { "Cache-Control": "public, s-maxage=60" };
/** `all=1` answers change only with a deploy. */
const ALL = { "Cache-Control": "public, s-maxage=86400" };

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const word = params.get("word");
  if (word === null || word.trim() === "") return badRequest("missing-word");
  if (tooLong(word)) return badRequest("word-too-long");
  // Only the exact value 1; anything else gets one drawing, as before.
  const all = params.get("all") === "1";
  const ok = (body: DrawingResponse | AllDrawingsResponse) =>
    Response.json(body, { headers: all ? ALL : ONE_PICK });

  if (!isEnglish(params.get("lang"))) return ok({ matched: false, reason: "unsupported-language" });

  const match = matchWord(word);
  if (match === null) return ok({ matched: false, word, reason: "no-category" });

  const data = await loadCategory(match.category);
  const found = { matched: true, word, category: match.category, via: match.via } as const;
  return all
    ? ok({ ...found, drawings: allDrawings(data), attribution: data.attribution })
    : ok({ ...found, drawing: pickDrawing(data), attribution: data.attribution });
}
