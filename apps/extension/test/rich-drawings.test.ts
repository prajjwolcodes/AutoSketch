// T11.6: rich drawings in the background worker (docs/specs/11-scene-recipes.md §10): which picture of a
// word comes when, its scene, and what is left of an answer that isn't valid, with a fake fetch.
import type {
  AllDrawingsResponse,
  QDDrawing,
  Recipe,
  SceneRequest,
  TurnDrawing,
  WordScenes,
} from "@autosketch/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDrawingSource,
  SCENE_CACHE_LIMIT,
  SCENES_KEY,
  type SessionArea,
} from "../src/background/drawings";
import { composeTurnScene, readScenes } from "../src/background/scene";
import { ball, house, houseRecipe, houseScene, PARTS } from "./fixtures/scene";

const CANVAS: SceneRequest = { width: 400, height: 300, brush: 10 };
const HALF: SceneRequest = { width: 200, height: 300, brush: 10, alone: true };

const scenes = (byHand: Recipe[], byRule: Recipe[] = []): WordScenes => ({
  byHand,
  byRule,
  parts: PARTS,
});

/** The fake API's answer: what each test says, for every word. */
let answer: Omit<Extract<AllDrawingsResponse, { matched: true }>, "word">;
let data: string;
let items: Record<string, unknown>;
const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
  const word = new URL(String(input)).searchParams.get("word") ?? "";
  return new Response(JSON.stringify({ ...answer, word }));
});
const session: SessionArea = {
  get: async (keys) => structuredClone(Object.fromEntries([keys].flat().map((k) => [k, items[k]]))),
  set: async (next) => void Object.assign(items, structuredClone(next)),
};
/** The pick's random value. */
let r: number;
const source = () =>
  createDrawingSource({
    base: "https://api.test",
    session,
    version: { current: async () => data },
    fetch,
    random: () => r,
  });

const doodles = (ids: string[], extra: Partial<typeof answer> = {}): typeof answer => ({
  matched: true,
  category: "house",
  via: "exact",
  source: "quickdraw",
  drawings: ids.map(house),
  attribution: "Quick, Draw!",
  ...extra,
});

async function get(
  drawings: ReturnType<typeof source>,
  options: { another?: boolean; scene?: SceneRequest } = { scene: CANVAS },
  word = "house",
): Promise<TurnDrawing> {
  const reply = await drawings.get(word, options);
  if (!("matched" in reply) || !reply.matched) throw new Error(JSON.stringify(reply));
  return reply;
}

beforeEach(() => {
  items = {};
  data = "data-1";
  r = 0;
  fetch.mockClear();
});

describe("which picture comes first (spec 11 §10)", () => {
  beforeEach(() => {
    const byRule = houseRecipe(["house-0", "house-1"], { fills: [] });
    answer = doodles(["house-0", "house-1", "house-2", "house-3"], {
      scenes: scenes([houseRecipe(["house-2"])], [byRule]),
    });
  });
  const seen = ({ drawing, scene }: TurnDrawing) =>
    `${drawing.id} ${scene === undefined ? "outline" : "scene"}`;

  it("by hand, then by rule, then the outlines; then a new round", async () => {
    const drawings = source();
    const round = ["house-2 scene", "house-0 scene", "house-1 scene", "house-3 outline"];
    for (let i = 0; i < 2; i++) {
      for (const expected of round) expect(seen(await get(drawings))).toBe(expected);
    }
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0]![0])).toMatch(
      /\/api\/v1\/drawing\?word=house&all=1&scene=1$/,
    );
  });

  it("at random among those of the same kind", async () => {
    r = 0.99;
    const drawings = source();
    const got = [];
    for (let i = 0; i < 4; i++) got.push(seen(await get(drawings)));
    expect(got).toEqual(["house-2 scene", "house-1 scene", "house-0 scene", "house-3 outline"]);
  });

  it("a new round never starts with the picture just drawn", async () => {
    // Only one has a recipe by hand: the round before ended with it, as after a change to Rich.
    const drawings = source();
    r = 0.6; // the third of four
    expect(seen(await get(drawings, {}))).toBe("house-2 outline");
    r = 0;
    for (const id of ["house-0", "house-1", "house-3"]) {
      expect((await get(drawings)).drawing.id).toBe(id);
    }
    expect((await get(drawings)).drawing.id).toBe("house-2");
    answer = doodles(["house-2"], { scenes: scenes([houseRecipe(["house-2"])]) });
    data = "data-2";
    for (let i = 0; i < 3; i++) expect(seen(await get(drawings))).toBe("house-2 scene");
  });

  it("the style Simple: every drawing alike, as outlines", async () => {
    const drawings = source();
    r = 0;
    for (const id of ["house-0", "house-1", "house-2", "house-3", "house-0"]) {
      const reply = await get(drawings, {});
      expect(reply.drawing.id).toBe(id);
      expect(reply).not.toHaveProperty("scene");
      expect(reply.choices).toBe(4);
    }
  });

  it("a restarted worker goes on, with the scenes, without asking again", async () => {
    await get(source());
    expect(seen(await get(source()))).toBe("house-0 scene");
    expect(fetch).toHaveBeenCalledTimes(1);
    // Without its recipes in the storage, the word is asked for again.
    delete items[SCENES_KEY];
    await get(source());
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("other data at the API drops the scenes too", async () => {
    const drawings = source();
    await get(drawings);
    data = "data-2";
    answer = doodles(["house-0", "house-1", "house-2", "house-3"]);
    expect(seen(await get(drawings))).toBe("house-0 outline");
    expect(items[SCENES_KEY]).toEqual({});
  });

  it(`keeps the scenes of the newest ${SCENE_CACHE_LIMIT} words`, async () => {
    const drawings = source();
    for (let i = 0; i <= SCENE_CACHE_LIMIT; i++) await get(drawings, {}, `house ${i}`);
    const kept = Object.keys(items[SCENES_KEY] as object);
    expect(kept).toHaveLength(SCENE_CACHE_LIMIT);
    expect(kept).not.toContain("house 0");
    fetch.mockClear();
    expect((await get(drawings, { scene: CANVAS }, "house 1")).word).toBe("house 1");
    expect(fetch).not.toHaveBeenCalled();
    await get(drawings, { scene: CANVAS }, "house 0");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("an icon word", () => {
  const icon = (id: string): QDDrawing => house(id);
  const credit = (name: string) => ({
    attribution: name,
    set: { prefix: name, name, author: "A", licence: "MIT", licenceUrl: "https://example.test" },
  });
  beforeEach(() => {
    answer = {
      matched: true,
      category: "icons:house",
      via: "icon",
      source: "icons",
      drawings: [icon("a:house")],
      ...credit("a"),
      others: [
        { drawing: icon("b:house"), ...credit("b") },
        { drawing: icon("c:house"), ...credit("c") },
      ],
      scenes: scenes([houseRecipe(["c:house"])], [houseRecipe(["b:house"])]),
    };
  });

  it("starts each turn with the one by hand; Draw another goes on in order, each with its credit", async () => {
    const drawings = source();
    const got = [];
    for (const another of [false, true, true, true, false]) {
      const reply = await get(drawings, { scene: CANVAS, another });
      got.push(`${reply.drawing.id} ${reply.attribution} ${reply.scene === undefined}`);
      expect(reply.choices).toBe(3);
    }
    expect(got).toEqual([
      "c:house c false",
      "b:house b false",
      "a:house a true",
      "c:house c false",
      "c:house c false",
    ]);
  });
});

describe("a scene that isn't of one of the word's own drawings", () => {
  const beach: Recipe = {
    word: "beach",
    background: { colour: "Skyblue", ground: "sand" },
    props: [{ word: "sun", slot: "main", scale: 1 }],
  };
  const can: Recipe = { word: "cola", subject: "sun", drawings: ["sun-1"], fills: [] };

  it("comes first, as one more picture; its outline is the word's own drawing", async () => {
    answer = doodles(["house-0", "house-1"], { scenes: scenes([beach]) });
    const drawings = source();
    const first = await get(drawings);
    expect(first).toMatchObject({ drawing: { id: "house-0" }, choices: 3 });
    expect(new Set(first.scene?.steps.map(({ what }) => what))).toContain("sun");
    const second = await get(drawings, { scene: CANVAS, another: true });
    expect(second.drawing.id).toBe("house-0");
    expect(second).not.toHaveProperty("scene");
    expect(await get(drawings, {})).toMatchObject({ choices: 2 });
  });

  it("isn't for half a canvas, without a subject", async () => {
    answer = doodles(["house-0"], { scenes: scenes([beach]) });
    const outline = await get(source(), { scene: HALF });
    expect(outline).toMatchObject({ drawing: { id: "house-0" }, choices: 1 });
    expect(outline).not.toHaveProperty("scene");
    answer = doodles(["house-0"], { scenes: scenes([can]) });
    items = {};
    const reply = await get(source(), { scene: HALF });
    expect(new Set(reply.scene?.steps.map(({ what }) => what))).toEqual(new Set(["sun"]));
  });
});

describe("the scene", () => {
  it("is composed for the canvas asked for, with the parts and their looks", async () => {
    answer = doodles(["house-1"], { scenes: scenes([houseRecipe(["house-1"])]) });
    const { scene } = await get(source());
    expect(scene).toEqual({ width: 400, height: 300, steps: houseScene(CANVAS).steps });
    expect(scene?.steps[0]).toMatchObject({ layer: "background", tool: "fill" });
    expect(scene?.steps.filter(({ what }) => what === "sun").map(({ tool }) => tool)).toContain(
      "fill",
    );
  });

  it("for half a canvas is the subject with its fills, and nothing around it", async () => {
    answer = doodles(["house-1"], { scenes: scenes([houseRecipe(["house-1"])]) });
    const { scene } = await get(source(), { scene: HALF });
    expect(scene).toEqual({ width: 200, height: 300, steps: houseScene(HALF).steps });
    expect(new Set(scene?.steps.map(({ layer }) => layer))).toEqual(new Set(["subject", "fills"]));
  });

  it("is left out when it can't be composed: the word is drawn as an outline", () => {
    const own = house("house-1");
    const recipe = houseRecipe(["house-1"]);
    expect(composeTurnScene(recipe, own, PARTS, CANVAS)).not.toBeNull();
    expect(composeTurnScene(recipe, null, PARTS, CANVAS)).toBeNull(); // no drawing for its subject
    const broken = { ...PARTS, drawings: null as unknown as typeof PARTS.drawings };
    expect(composeTurnScene(recipe, own, broken, CANVAS)).toBeNull();
  });
});

describe("readScenes: what is left of an answer", () => {
  const good = houseRecipe(["house-1"]);

  it("all of a good one", () => {
    expect(readScenes(JSON.parse(JSON.stringify(scenes([good], [good]))))).toEqual(
      scenes([good], [good]),
    );
  });

  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["not an object", "scenes"],
    ["no recipe", { byHand: [], byRule: [], parts: PARTS }],
    ["lists that aren't lists", { byHand: {}, byRule: 3, parts: PARTS }],
    ["a colour that the game hasn't", { byHand: [{ ...good, line: "Teal" }], parts: PARTS }],
    ["a part without a drawing", { byHand: [good], parts: { looks: {}, drawings: {} } }],
    ["no parts", { byHand: [good] }],
  ])("%s: null", (_, value) => {
    expect(readScenes(value)).toBeNull();
  });

  it("the valid part of the rest", () => {
    const got = readScenes({
      byHand: [{ ...good, props: "sun" }, good],
      byRule: [null],
      parts: {
        looks: { sun: { fills: [{ region: "largest", colour: "Teal" }] }, moon: { line: "Gray" } },
        drawings: { sun: [{ id: "x", strokes: [[[1]]] }, ball("sun-1")], moon: "round" },
      },
    });
    expect(got).toEqual({
      byHand: [good],
      byRule: [],
      parts: { looks: { moon: { line: "Gray" } }, drawings: { sun: [ball("sun-1")] } },
    });
  });
});
