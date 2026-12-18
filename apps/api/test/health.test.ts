import { readFile } from "node:fs/promises";
import type { DataIndex, HealthResponse } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { GET } from "../app/api/health/route";

describe("GET /api/health", () => {
  it("returns ok with the category count, data version and data hash from index.json", async () => {
    const index = JSON.parse(
      await readFile(new URL("../public/data/index.json", import.meta.url), "utf8"),
    ) as DataIndex;
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as HealthResponse;
    expect(body).toEqual({
      ok: true,
      categories: 345,
      dataVersion: 1,
      dataHash: index.dataHash,
    });
    expect(body.dataHash).toMatch(/^[0-9a-f]{16}$/);
  });
});
