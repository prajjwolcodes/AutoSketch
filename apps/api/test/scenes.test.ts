// GET /api/v1/drawing with scene=1 (docs/specs/11-scene-recipes.md §11), against the committed data.
import type { AllDrawingsResponse, WordScenes } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { GET } from "../app/api/v1/drawing/route";
import { loadScenes } from "../lib/scenes";

const url = (word: string, more = "") =>
  `https://api.test/api/v1/drawing?word=${encodeURIComponent(word)}&all=1${more}`;
async function ask(word: string) {
  const response = await GET(new Request(url(word, "&scene=1")));
  const reply = (await response.json()) as AllDrawingsResponse;
  if (!reply.matched) throw new Error(`${word}: no match`);
  return { response, reply };
}
const scenesOf = async (word: string) => (await ask(word)).reply.scenes;
const partWords = ({ parts }: WordScenes) => Object.keys(parts.drawings).sort();
const ids = (reply: Extract<AllDrawingsResponse, { matched: true }>) => [
  ...reply.drawings.map(({ id }) => id),
  ...(reply.others ?? []).map(({ drawing }) => drawing.id),
];

describe("GET /api/v1/drawing?all=1&scene=1", () => {
  it.each(["cat", "cola", "bell", "small police car", "Kittens"])(
    "%s: the same answer as without it, with the scenes added, and the same CDN caching",
    async (word) => {
      const plain = await GET(new Request(url(word)));
      const { response, reply } = await ask(word);
      const { scenes, ...rest } = reply;
      expect(JSON.stringify(rest)).toBe(await plain.text());
      expect(scenes).toBeDefined();
      expect(response.headers.get("cache-control")).toBe(plain.headers.get("cache-control"));
    },
  );

  it.each(["", "0", "true"])("only for scene=1, not for %j", async (value) => {
    const plain = await (await GET(new Request(url("cat")))).text();
    const other = await (await GET(new Request(url("cat", `&scene=${value}`)))).text();
    expect(other).toBe(plain);
  });

  it("without all=1 there is one drawing, and no scene", async () => {
    const request = new Request("https://api.test/api/v1/drawing?word=cat&scene=1");
    const reply = (await (await GET(request)).json()) as object;
    expect(reply).toHaveProperty("drawing");
    expect(reply).not.toHaveProperty("scenes");
  });

  it("the cat: by hand for one drawing, by rule for others, each one of the answer's own", async () => {
    const { reply } = await ask("cat");
    const { byHand, byRule } = reply.scenes!;
    expect(byHand).toHaveLength(1);
    expect(byRule.length).toBeGreaterThan(0);
    const named = [...byHand, ...byRule].flatMap(({ drawings = [] }) => drawings);
    expect(named.length).toBeGreaterThan(5);
    expect(new Set(named).size).toBe(named.length);
    for (const id of named) expect(ids(reply)).toContain(id);
  });

  it("each recipe's parts come with it, and only those", async () => {
    for (const word of ["cat", "house", "rocket", "beach", "night", "cola"]) {
      const scenes = (await scenesOf(word))!;
      const recipes = [...scenes.byHand, ...scenes.byRule];
      const used = new Set(
        recipes.flatMap(({ props = [], details = [] }) =>
          [...props, ...details].flatMap((part) => part.word ?? []),
        ),
      );
      if (word === "cola") used.add("soda can"); // a drawing of another word
      expect(partWords(scenes), word).toEqual([...used].sort());
      for (const list of Object.values(scenes.parts.drawings)) expect(list).not.toEqual([]);
    }
  });

  it("a part that names its drawings comes with those, not with all that there are", async () => {
    const [rain] = (await scenesOf("rain"))!.byHand;
    const parts = (await scenesOf("rain"))!.parts.drawings;
    for (const word of ["cloud", "umbrella"]) {
      const named = [...(rain!.props ?? []), ...(rain!.details ?? [])]
        .filter((part) => part.word === word)
        .flatMap(({ drawings = [] }) => drawings);
      expect(named, word).not.toEqual([]);
      expect(parts[word]!.map(({ id }) => id).sort(), word).toEqual([...new Set(named)].sort());
    }
  });

  it("cola's scene is of the soda can, whose drawing comes with the parts", async () => {
    const { reply } = await ask("cola");
    const [can] = reply.scenes!.byHand;
    expect(can).toMatchObject({ word: "cola", subject: "soda can" });
    const parts = reply.scenes!.parts.drawings["soda can"]!;
    expect(parts.map(({ id }) => id)).toEqual(can!.drawings);
    expect(ids(reply)).not.toContain(parts[0]!.id);
  });

  it("beach has a scene without a subject of its own", async () => {
    const [beach] = (await scenesOf("beach"))!.byHand;
    expect(beach).not.toHaveProperty("subject");
    expect(beach!.props?.length).toBeGreaterThan(0);
  });

  it("a word that isn't in our list gets the scenes of the picture that it is drawn with", async () => {
    const { reply } = await ask("small police car");
    expect(reply.category).toBe("car");
    expect(reply.scenes).toEqual(await scenesOf("car"));
    for (const { drawings = [] } of reply.scenes!.byRule) {
      for (const id of drawings) expect(ids(reply)).toContain(id);
    }
  });

  it("a first character that has no file is no error: the picture's scenes, if there are any", async () => {
    const match = { source: "quickdraw", category: "house", via: "exact" } as const;
    expect(await loadScenes("3 houses", match)).toEqual(await scenesOf("house"));
    expect(await loadScenes("3 houses", { ...match, category: "3 houses" })).toBeNull();
  });

  it("no scenes field for a word that stays an outline, and none for no match", async () => {
    const none = await GET(new Request(url("xyzzy", "&scene=1")));
    expect(await none.json()).toEqual({ matched: false, word: "xyzzy", reason: "no-category" });
    expect((await ask("squiggle")).reply).not.toHaveProperty("scenes");
  });

  it("stays small", async () => {
    for (const word of ["cat", "house", "car", "beach", "bell"]) {
      const size = JSON.stringify(await scenesOf(word)).length;
      expect(size, word).toBeLessThan(40_000);
    }
  });
});
