import { readFileSync } from "node:fs";
import type { CategoriesResponse, DataIndex } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { GET } from "../app/api/v1/categories/route";

const readJson = <T>(path: string): T =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;

describe("GET /api/v1/categories", () => {
  it("returns index.json plus the sorted alias keys, cached for a day", async () => {
    const index = readJson<DataIndex>("../public/data/index.json");
    const { aliases } = readJson<{ aliases: Record<string, string> }>("../data/aliases.json");
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=86400");
    const body = (await response.json()) as CategoriesResponse;
    expect(body).toEqual({ ...index, aliases: Object.keys(aliases).sort() });
    expect(body.categories).toHaveLength(345);
    expect(body.aliases).toContain("kitty");
    expect(body.aliases).not.toContain("dog house"); // deny entries are not aliases
  });
});
