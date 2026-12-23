// GET /api/v1/drawing?word=<string>&lang=en[&all=1] (docs/specs/04-backend-api.md §4; icon matches:
// spec 08 §5).
import {
  ICON_CATEGORY_PREFIX,
  type AllDrawingsResponse,
  type DrawingResponse,
  type MatchedFields,
  type QDDrawing,
  type WordMatch,
} from "@autosketch/shared";
import { allDrawings, loadCategory, pickDrawing } from "../../../../lib/drawings";
import { loadIcon, setAttribution } from "../../../../lib/icons";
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

  const { found, drawings, pick } =
    match.source === "icons" ? await iconMatch(word, match.key) : await quickDrawMatch(word, match);
  return all ? ok({ ...found, drawings: drawings() }) : ok({ ...found, drawing: pick() });
}

type Found = { found: MatchedFields; drawings: () => QDDrawing[]; pick: () => QDDrawing };

async function quickDrawMatch(
  word: string,
  match: Extract<WordMatch, { source: "quickdraw" }>,
): Promise<Found> {
  const data = await loadCategory(match.category);
  return {
    found: {
      matched: true,
      word,
      category: match.category,
      via: match.via,
      source: "quickdraw",
      attribution: data.attribution,
    },
    drawings: () => allDrawings(data),
    pick: () => pickDrawing(data),
  };
}

/** One drawing per key: `all=1` lists it alone, and a pick is always it. */
async function iconMatch(word: string, key: string): Promise<Found> {
  const { drawing, set } = await loadIcon(key);
  return {
    found: {
      matched: true,
      word,
      category: `${ICON_CATEGORY_PREFIX}${key}` as const,
      via: "icon",
      source: "icons",
      attribution: set.attribution,
      set: setAttribution(set),
    },
    drawings: () => [drawing],
    pick: () => drawing,
  };
}
