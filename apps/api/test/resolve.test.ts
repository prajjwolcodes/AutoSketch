// GET /api/v1/resolve (spec 04 §4, spec 07 §5), against the committed data and alias file.
import type { ApiError, DrawingResponse, ResolveResponse } from "@autosketch/shared";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as drawing } from "../app/api/v1/drawing/route";
import { GET } from "../app/api/v1/resolve/route";
import { createGuard } from "../lib/guard";
import { aliases, categories } from "../lib/drawings";
import { RateLimiter } from "../lib/rate-limit";
import { MAX_RESOLVE_WORDS } from "../lib/words";

const get = (query: string) => GET(new Request(`https://api.test/api/v1/resolve${query}`));
/** `?words=` with each word encoded and the words joined with literal commas, as the extension sends. */
const words = (...list: string[]) => `?words=${list.map(encodeURIComponent).join(",")}`;
const body = async (response: Response) => (await response.json()) as ResolveResponse;

describe("GET /api/v1/resolve: 400s", () => {
  it.each([
    ["no words parameter", "", "missing-words"],
    ["an empty words", "?words=", "missing-words"],
    ["only blank entries", "?words=%20,,%20%20,", "missing-words"],
    ["11 entries", words(..."abcdefghijk".split("")), "too-many-words"],
    ["an entry over 64 characters", words("cat", "a".repeat(65)), "word-too-long"],
  ])("rejects %s", async (_case, query, error) => {
    const response = await get(query);
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()) as ApiError).toEqual({ error });
  });

  it("checks the count before the length, and both before the language", async () => {
    const eleven = [..."abcdefghij".split(""), "a".repeat(65)];
    expect(await (await get(words(...eleven))).json()).toEqual({ error: "too-many-words" });
    expect((await get("?lang=de")).status).toBe(400);
    expect((await get(`${words("a".repeat(65))}&lang=de`)).status).toBe(400);
  });

  it("accepts exactly 10 entries, and 64 characters counted as Unicode characters", async () => {
    expect(MAX_RESOLVE_WORDS).toBe(10);
    expect((await get(words(..."abcdefghij".split("")))).status).toBe(200);
    expect((await get(words("a".repeat(64), "🐱".repeat(64)))).status).toBe(200);
  });

  it("counts the entries after dropping empty ones", async () => {
    const ten = `?words=${"abcdefghij".split("").join(",")},,%20,`;
    expect((await get(ten)).status).toBe(200);
  });
});

describe("GET /api/v1/resolve: results", () => {
  it("answers each entry in order, duplicates kept, with day-long CDN caching", async () => {
    const response = await get(words("xyzzy", "cat", "Kittens", "cat"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json/);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=86400");
    expect(await body(response)).toEqual({
      results: [
        { word: "xyzzy", drawable: false, source: null },
        { word: "cat", drawable: true, source: "quickdraw", category: "cat", via: "exact" },
        { word: "Kittens", drawable: true, source: "quickdraw", category: "cat", via: "plural" },
        { word: "cat", drawable: true, source: "quickdraw", category: "cat", via: "exact" },
      ],
    });
  });

  it("trims each entry and echoes it trimmed, skipping empty entries", async () => {
    const result = await body(await get("?words=%20Yogi%20Bear%20,,The%20Eiffel%20Tower,"));
    expect(result).toEqual({
      results: [
        {
          word: "Yogi Bear",
          drawable: true,
          source: "quickdraw",
          category: "bear",
          via: "partial",
        },
        {
          word: "The Eiffel Tower",
          drawable: true,
          source: "quickdraw",
          category: "The Eiffel Tower",
          via: "exact",
        },
      ],
    });
  });

  it("never matches a word containing + (Combination mode, spec 07 §6)", async () => {
    const sent = ["eye+baseball bat", "cloud+London Eye", "cat+", "C++", "eye", "baseball bat"];
    const { results } = await body(await get(words(...sent)));
    expect(results.map((r) => [r.word, r.drawable])).toEqual([
      ["eye+baseball bat", false],
      ["cloud+London Eye", false],
      ["cat+", false],
      ["C++", false],
      ["eye", true],
      ["baseball bat", true],
    ]);
  });

  it("answers a word on the alias file's deny list, and its plural, as not drawable", async () => {
    expect(aliases.deny).toContain("corn dog");
    expect(await body(await get(words("corn dog", "corn dogs")))).toEqual({
      results: [
        { word: "corn dog", drawable: false, source: null },
        { word: "corn dogs", drawable: false, source: null },
      ],
    });
  });
});

describe("GET /api/v1/resolve: language", () => {
  it("answers every word not drawable for anything but en and en-*", async () => {
    for (const lang of ["de", "eng", "en_US"]) {
      const response = await get(`${words("cat", "dog")}&lang=${lang}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("public, s-maxage=86400");
      expect(await body(response)).toEqual({
        results: [
          { word: "cat", drawable: false, source: null },
          { word: "dog", drawable: false, source: null },
        ],
        reason: "unsupported-language",
      });
    }
  });

  it("defaults to en and accepts en-* in any case", async () => {
    for (const query of [words("cat"), `${words("cat")}&lang=EN`, `${words("cat")}&lang=en-GB`]) {
      expect(await body(await get(query)), query).toEqual({
        results: [
          { word: "cat", drawable: true, source: "quickdraw", category: "cat", via: "exact" },
        ],
      });
    }
  });
});

describe("GET /api/v1/resolve agrees with /api/v1/drawing", () => {
  const drawingOf = async (word: string) =>
    (await (
      await drawing(new Request(`https://api.test/api/v1/drawing?word=${encodeURIComponent(word)}`))
    ).json()) as DrawingResponse;

  it("for every category, alias key of both kinds and deny entry", async () => {
    const all = [
      ...categories,
      ...Object.keys(aliases.aliases),
      ...Object.keys(aliases.icons),
      ...aliases.deny,
    ];
    expect(all.length).toBeGreaterThan(1500);
    for (let i = 0; i < all.length; i += MAX_RESOLVE_WORDS) {
      const batch = all.slice(i, i + MAX_RESOLVE_WORDS);
      const { results } = await body(await get(words(...batch)));
      expect(results.map((r) => r.word)).toEqual(batch);
      for (const result of results) {
        const expected = await drawingOf(result.word);
        if (expected.matched) {
          expect(result, result.word).toEqual({
            word: result.word,
            drawable: true,
            source: expected.source,
            category: expected.category,
            via: expected.via,
          });
        } else {
          expect(result, result.word).toEqual({ word: result.word, drawable: false, source: null });
        }
      }
    }
  });
});

describe("GET /api/v1/resolve: rate limit", () => {
  it("counts against the same per-IP limit as every /api/* route", async () => {
    const limiter = new RateLimiter({ limit: 60, windowMs: 60_000, now: () => 0 });
    const guard = createGuard({ limiter, allowedOrigins: () => undefined });
    const request = () =>
      new NextRequest(`https://api.test/api/v1/resolve${words("cat")}`, {
        headers: { "x-real-ip": "1.2.3.4" },
      });
    for (let i = 0; i < 60; i++) expect((await guard(request())).status).toBe(200);
    expect((await guard(request())).status).toBe(429);
  });
});
