// GET /api/v1/resolve?words=<w1>,<w2>,…&lang=en (docs/specs/04-backend-api.md §4, spec 07 §5):
// which of the words can be drawn, resolved exactly as /api/v1/drawing would. No data file is read.
import { ICON_CATEGORY_PREFIX, type ResolveResponse, type ResolveResult } from "@autosketch/shared";
import { badRequest, isEnglish, matchWord, parseWords } from "../../../../lib/words";

/** The answer has no random part and changes only with a deploy. */
const CACHE = { "Cache-Control": "public, s-maxage=86400" };

export function GET(request: Request): Response {
  const params = new URL(request.url).searchParams;
  const words = parseWords(params.get("words"));
  if (typeof words === "string") return badRequest(words);
  const ok = (body: ResolveResponse) => Response.json(body, { headers: CACHE });

  const none = (word: string) => ({ word, drawable: false, source: null }) as const;
  if (!isEnglish(params.get("lang"))) {
    return ok({ results: words.map(none), reason: "unsupported-language" });
  }
  return ok({ results: words.map(resolveOne) });
}

function resolveOne(word: string): ResolveResult {
  const match = matchWord(word);
  if (match === null) return { word, drawable: false, source: null };
  if (match.source === "icons") {
    const category = `${ICON_CATEGORY_PREFIX}${match.key}` as const;
    return { word, drawable: true, source: "icons", category, via: match.via };
  }
  return { word, drawable: true, source: "quickdraw", category: match.category, via: match.via };
}
