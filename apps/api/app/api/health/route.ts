// GET /api/health (docs/specs/04-backend-api.md §4): the API is up, and which data it serves.
// index.json is imported, so it is bundled at build time: the response describes exactly the data
// deployed with this build.
import type { DataIndex, HealthResponse } from "@autosketch/shared";
import indexJson from "../../../public/data/index.json";

// Also checks, at compile time, that the committed index.json has the DataIndex shape.
const index: DataIndex = indexJson;

const body: HealthResponse = {
  ok: true,
  categories: index.categories.length,
  dataVersion: index.version,
  dataHash: index.dataHash,
};

export function GET(): Response {
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
