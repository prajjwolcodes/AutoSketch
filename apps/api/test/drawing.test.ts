// GET /api/v1/drawing (spec 04 §4), against the committed data and alias file.
import { readFileSync } from "node:fs";
import {
  resolveCategory,
  type AllDrawingsResponse,
  type ApiError,
  type CategoryData,
  type DataIndex,
  type DrawingResponse,
} from "@autosketch/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/v1/drawing/route";
import { aliases, categories, loadCategory, pickDrawing } from "../lib/drawings";

const read = <T>(path: string): T =>
  JSON.parse(readFileSync(new URL(`../public/data/${path}`, import.meta.url), "utf8")) as T;
const index = read<DataIndex>("index.json");

const get = (query: string) => GET(new Request(`https://api.test/api/v1/drawing${query}`));
const body = async (response: Response) => (await response.json()) as DrawingResponse;
const word = (value: string) => `?word=${encodeURIComponent(value)}`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/v1/drawing: 400s", () => {
  it.each([
    ["no word parameter", "", "missing-word"],
    ["an empty word", "?word=", "missing-word"],
    ["a blank word", "?word=%20%20", "missing-word"],
    ["a word over 64 characters", word("a".repeat(65)), "word-too-long"],
  ])("rejects %s", async (_case, query, error) => {
    const response = await get(query);
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()) as ApiError).toEqual({ error });
  });

  it("accepts exactly 64 characters, counted as Unicode characters", async () => {
    expect((await get(word("a".repeat(64)))).status).toBe(200);
    expect((await get(word("🐱".repeat(64)))).status).toBe(200); // 128 UTF-16 code units
  });

  it("checks the word before the language", async () => {
    expect((await get("?lang=de")).status).toBe(400);
  });
});

describe("GET /api/v1/drawing: language", () => {
  it("answers unsupported-language for anything but en and en-*", async () => {
    for (const lang of ["de", "fr", "eng", "english", "en_US", "es-en"]) {
      const response = await get(`${word("cat")}&lang=${lang}`);
      expect(response.status).toBe(200);
      expect(await body(response)).toEqual({ matched: false, reason: "unsupported-language" });
    }
  });

  it("defaults to en and ignores case", async () => {
    expect(await body(await get(word("cat")))).toMatchObject({ matched: true });
    expect(await body(await get(`${word("cat")}&lang=EN`))).toMatchObject({ matched: true });
  });

  it("accepts any en-* language as en", async () => {
    for (const lang of ["en-US", "en-GB", "EN-au", "en-Latn-IN"]) {
      expect(await body(await get(`${word("cat")}&lang=${lang}`)), lang).toMatchObject({
        matched: true,
        category: "cat",
      });
    }
  });
});

describe("GET /api/v1/drawing: matches", () => {
  it("returns a drawing from the category's 30, with via, attribution and cache headers", async () => {
    const response = await get(`${word("cat")}&lang=en`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json/);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=60");
    const result = await body(response);
    expect(result).toMatchObject({
      matched: true,
      word: "cat",
      category: "cat",
      via: "exact",
      source: "quickdraw",
      attribution: "Quick, Draw! by Google Creative Lab, CC BY 4.0",
    });
    if (!result.matched) throw new Error("expected a match");
    const { drawings } = read<CategoryData>("cat.json");
    expect(drawings).toContainEqual({ id: result.drawing.id, strokes: result.drawing.strokes });
    expect(result.drawing).toMatchObject({ width: 256, height: 256 });
  });

  it.each([
    ["Kittens", "cat", "plural"],
    ["The Eiffel Tower", "The Eiffel Tower", "exact"],
    ["eiffel tower", "The Eiffel Tower", "alias"],
    ["bikes", "bicycle", "plural"],
    ["icecream", "ice cream", "compact"],
    ["Yogi Bear", "bear", "partial"],
  ])("resolves %s to %s by %s, echoing the word as sent", async (sent, category, via) => {
    expect(await body(await get(word(sent)))).toMatchObject({
      matched: true,
      word: sent,
      category,
      via,
    });
  });

  // "corn dog" is on the alias file's deny list: rule 5 would draw a dog.
  it.each(["corn dog", "xyzzy", "?!"])("answers no-category for %s", async (sent) => {
    const response = await get(word(sent));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=60");
    expect(await body(response)).toEqual({ matched: false, word: sent, reason: "no-category" });
  });

  it.each([
    ["eye+baseball bat", "bat"],
    ["cloud+London Eye", "eye"],
  ])(
    "answers no-category for the Combination word %s (v1 drew %s), also with all=1",
    async (sent, wrong) => {
      // Without the rule, normalizing drops the "+" and rule 5 matches the last word.
      expect(resolveCategory(sent, categories, aliases)).toEqual({
        category: wrong,
        via: "partial",
      });
      const none = { matched: false, word: sent, reason: "no-category" };
      expect(await body(await get(word(sent)))).toEqual(none);
      expect(await body(await get(`${word(sent)}&all=1`))).toEqual(none);
    },
  );

  it("never matches a word containing +, wherever it is; the parts still match alone", async () => {
    for (const sent of ["cat+", "+cat", "c+at", "cat+dog", "C++"]) {
      expect(await body(await get(word(sent))), sent).toEqual({
        matched: false,
        word: sent,
        reason: "no-category",
      });
    }
    expect(await body(await get(word("eye")))).toMatchObject({ matched: true, category: "eye" });
    expect(await body(await get(word("baseball bat")))).toMatchObject({
      matched: true,
      category: "baseball bat",
    });
  });

  it("serves a drawing for every category in index.json", async () => {
    for (const { name } of index.categories) {
      const result = await body(await get(word(name)));
      expect(result, name).toMatchObject({ matched: true, category: name, via: "exact" });
    }
  });
});

describe("random pick and cache", () => {
  it("picks uniformly with Math.random across all 30 drawings", async () => {
    const { drawings } = read<CategoryData>("cat.json");
    const random = vi.spyOn(Math, "random");
    random.mockReturnValue(0);
    const first = await body(await get(word("cat")));
    random.mockReturnValue(0.9999);
    const last = await body(await get(word("cat")));
    if (!first.matched || !last.matched) throw new Error("expected matches");
    expect(first.drawing.id).toBe(drawings[0]?.id);
    expect(last.drawing.id).toBe(drawings[29]?.id);
  });

  it("maps every random value to a valid index", async () => {
    const data = await loadCategory("cat");
    for (const value of [0, 0.5, 0.999999]) {
      expect(data.drawings.map((d) => d.id)).toContain(pickDrawing(data, () => value).id);
    }
  });

  it("reads each category file once and caches it", async () => {
    expect(loadCategory("bicycle")).toBe(loadCategory("bicycle"));
    expect(await loadCategory("bicycle")).toBe(await loadCategory("bicycle"));
  });
});

describe("all=1: every drawing of the category", () => {
  const all = async (query: string) => {
    const response = await get(`${query}&all=1`);
    return { response, result: (await response.json()) as AllDrawingsResponse };
  };

  it("returns the category's 30 drawings in the file's order, with day-long CDN caching", async () => {
    const random = vi.spyOn(Math, "random");
    const { response, result } = await all(word("Kittens"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=86400");
    if (!result.matched) throw new Error("expected a match");
    expect(result).toMatchObject({
      word: "Kittens",
      category: "cat",
      via: "plural",
      attribution: "Quick, Draw! by Google Creative Lab, CC BY 4.0",
    });
    expect(result).not.toHaveProperty("drawing");
    const { drawings } = read<CategoryData>("cat.json");
    expect(result.drawings).toHaveLength(30);
    expect(result.drawings).toEqual(
      drawings.map(({ id, strokes }) => ({ id, strokes, width: 256, height: 256 })),
    );
    expect(random).not.toHaveBeenCalled();
  });

  it("answers no-category and unsupported-language as without all=1", async () => {
    const noMatch = await all(word("xyzzy"));
    expect(noMatch.result).toEqual({ matched: false, word: "xyzzy", reason: "no-category" });
    expect(noMatch.response.headers.get("cache-control")).toBe("public, s-maxage=86400");
    const german = await all(`${word("cat")}&lang=de`);
    expect(german.result).toEqual({ matched: false, reason: "unsupported-language" });
  });

  it("still rejects a bad word with a 400", async () => {
    const response = await get("?word=&all=1");
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each(["0", "true", "", "yes"])("gives one drawing for all=%j", async (value) => {
    const response = await get(`${word("cat")}&all=${value}`);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=60");
    expect(await body(response)).toHaveProperty("drawing");
  });
});
