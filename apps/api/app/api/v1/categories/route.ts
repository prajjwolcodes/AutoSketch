// GET /api/v1/categories (docs/specs/04-backend-api.md §4): index.json plus the alias keys.
import type { CategoriesResponse } from "@autosketch/shared";
import { aliases, index } from "../../../../lib/drawings";

const body: CategoriesResponse = { ...index, aliases: Object.keys(aliases.aliases).sort() };

export function GET(): Response {
  // Changes only with a deploy, so the CDN may keep it for a day.
  return Response.json(body, { headers: { "Cache-Control": "public, s-maxage=86400" } });
}
