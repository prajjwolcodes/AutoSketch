// GET /api/v1/drawing?word=<string>&lang=en[&all=1[&scene=1]] (docs/specs/04-backend-api.md §4; icon
// matches: spec 08 §5; scenes: spec 11 §11).
import {
  ICON_CATEGORY_PREFIX,
  type AllDrawingsResponse,
  type DrawingResponse,
  type MatchedFields,
  type OtherDrawing,
  type QDDrawing,
  type WordMatch,
} from "@autosketch/shared";
import { allDrawings, loadCategory, pickDrawing } from "../../../../lib/drawings";
import { loadIcons, setAttribution } from "../../../../lib/icons";
import { loadScenes } from "../../../../lib/scenes";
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

  const { found, drawings, pick, others } =
    match.source === "icons" ? await iconMatch(word, match) : await quickDrawMatch(word, match);
  if (!all) return ok({ ...found, drawing: pick() });
  const more = others();
  // The recipes for rich drawings, for extensions that can draw them. Without the parameter the answer
  // is what it always was.
  const scenes = params.get("scene") === "1" ? await loadScenes(word, match) : null;
  return ok({
    ...found,
    drawings: drawings(),
    ...(more.length === 0 ? {} : { others: more }),
    ...(scenes === null ? {} : { scenes }),
  });
}

type Found = {
  found: MatchedFields;
  drawings: () => QDDrawing[];
  pick: () => QDDrawing;
  others: () => OtherDrawing[];
};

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
    others: () => [],
  };
}

/**
 * An icon word's first drawing is the answer: `all=1` lists it alone in `drawings`, and a pick is
 * always it. The further ones go in `others`, which extensions up to 0.2.0 ignore (spec 04 §4).
 */
async function iconMatch(
  word: string,
  match: Extract<WordMatch, { source: "icons" }>,
): Promise<Found> {
  const { first, others } = await loadIcons(match.keys);
  return {
    found: {
      matched: true,
      word,
      category: `${ICON_CATEGORY_PREFIX}${match.key}` as const,
      via: match.via,
      source: "icons",
      attribution: first.set.attribution,
      set: setAttribution(first.set),
    },
    drawings: () => [first.drawing],
    pick: () => first.drawing,
    others: () =>
      others().map(({ drawing, set }) => ({
        drawing,
        attribution: set.attribution,
        set: setAttribution(set),
      })),
  };
}
