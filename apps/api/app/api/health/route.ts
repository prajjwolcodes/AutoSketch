// GET /api/health (docs/specs/04-backend-api.md §4): the API is up, and which data it serves.
// Both index.json files are imported, so they are bundled at build time: the response describes
// exactly the data deployed with this build.
import type { DataIndex, HealthResponse } from "@autosketch/shared";
import { iconIndex } from "../../../lib/icons";
import indexJson from "../../../public/data/index.json";

// Also checks, at compile time, that the committed index.json has the DataIndex shape.
const index: DataIndex = indexJson;

const body: HealthResponse = {
  ok: true,
  categories: index.categories.length,
  dataVersion: index.version,
  dataHash: index.dataHash,
  icons: iconIndex.keys.length,
  iconsVersion: iconIndex.version,
  iconsHash: iconIndex.dataHash,
};

export function GET(): Response {
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
