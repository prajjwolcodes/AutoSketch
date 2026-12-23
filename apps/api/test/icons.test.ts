// Icon answers (spec 08 §2, §5) from GET /api/v1/drawing and GET /api/v1/resolve, against the
// committed icon data in public/data/icons/.
import { readFileSync } from "node:fs";
import {
  iconKey,
  resolveCategory,
  type IconBucket,
  type IconIndex,
  type QDDrawing,
  type ResolveResponse,
} from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { GET as getDrawing } from "../app/api/v1/drawing/route";
import { GET as getResolve } from "../app/api/v1/resolve/route";
import { aliases, categories } from "../lib/drawings";
import { iconIndex, loadIcon } from "../lib/icons";
import { MAX_RESOLVE_WORDS } from "../lib/words";

const read = <T>(path: string): T =>
  JSON.parse(readFileSync(new URL(`../public/data/icons/${path}`, import.meta.url), "utf8")) as T;
const index = read<IconIndex>("index.json");
const bucketEntry = (key: string) => read<IconBucket>(`${key[0]}.json`).icons[key];

/**
 * Any /api/v1/drawing body, loosely typed: each test checks the fields it reads, and the shared
 * types are checked by drawing-response.contract.test.ts.
 */
type Body = { matched: boolean; drawing: QDDrawing; drawings: QDDrawing[] } & Partial<
  Record<"word" | "category" | "via" | "source" | "attribution" | "reason", string>
>;

const drawing = async (word: string, all = false) => {
  const query = `word=${encodeURIComponent(word)}${all ? "&all=1" : ""}`;
  const response = await getDrawing(new Request(`https://api.test/api/v1/drawing?${query}`));
  return { response, body: (await response.json()) as Body };
};
const resolve = async (words: string[]) => {
  const query = words.map(encodeURIComponent).join(",");
  const response = getResolve(new Request(`https://api.test/api/v1/resolve?words=${query}`));
  const body = (await response.json()) as ResolveResponse;
  return body.results;
};

describe("icon matches from /api/v1/drawing (spec 08 §5)", () => {
  it("answers an icon word with its drawing, icons:<key>, via icon, and the set's credit", async () => {
    const { response, body } = await drawing("lock");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=60");
    const entry = bucketEntry("lock")!;
    const set = index.sets.find((s) => s.prefix === entry.set)!;
    expect(body).toEqual({
      matched: true,
      word: "lock",
      category: "icons:lock",
      via: "icon",
      source: "icons",
      drawing: {
        id: `${entry.set}:${entry.icon}`,
        strokes: entry.strokes,
        width: 256,
        height: 256,
      },
      attribution: set.attribution,
      set: {
        prefix: set.prefix,
        name: set.name,
        author: set.author,
        licence: set.licence,
        licenceUrl: set.licenceUrl,
      },
    });
    // Tabler's lock is in its "System" category, so Lucide's is served (spec 08 §2).
    expect(body.drawing.id).toBe("lucide:lock");
    expect(body.attribution).toBe("Lucide by Lucide Contributors, ISC");
  });

  it("all=1 lists the key's one drawing, with day-long caching", async () => {
    const one = await drawing("Locks");
    const { response, body } = await drawing("Locks", true);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=86400");
    expect(body.drawings).toEqual([one.body.drawing]);
    expect(body).toMatchObject({ word: "Locks", category: "icons:lock", via: "icon" });
    expect("drawing" in body).toBe(false);
  });

  it("keeps Quick, Draw! rules 1–4 first, now saying source quickdraw", async () => {
    expect(index.keys).toContain("cat");
    expect((await drawing("cat")).body).toMatchObject({
      matched: true,
      category: "cat",
      via: "exact",
      source: "quickdraw",
      attribution: "Quick, Draw! by Google Creative Lab, CC BY 4.0",
    });
    expect("set" in (await drawing("cat")).body).toBe(false);
  });

  it.each([
    ["Christmas tree", "tree", "christmas-tree"],
    ["shooting star", "star", "shooting-star"],
    ["rocking chair", "chair", "rocking-chair"],
    ["cable car", "car", "cable-car"],
    ["hard hat", "hat", "hard-hat"],
    ["steering wheel", "wheel", "steering-wheel"],
    ["Ferris wheel", "wheel", "ferris-wheel"],
    ["swimming pool", "pool", "swimming-pool"],
  ])("draws %s as an icon, not as rule 5's %s (the 8 conflicts)", async (word, partial, key) => {
    expect(resolveCategory(word, categories, aliases)).toEqual({
      category: partial,
      via: "partial",
    });
    expect((await drawing(word)).body).toMatchObject({
      category: `icons:${key}`,
      via: "icon",
      source: "icons",
    });
  });

  it("still draws rule 5 where no icon matches", async () => {
    expect(iconKey("polar bear")).toBe("polar-bear");
    expect(index.keys).not.toContain("polar-bear");
    expect((await drawing("polar bear")).body).toMatchObject({
      category: "bear",
      via: "partial",
      source: "quickdraw",
    });
  });

  it("gives deniedWords no icon, while the key they would reach stays served", async () => {
    expect(index.deniedWords).toEqual(["new", "ring", "sunshine"]);
    for (const word of ["ring", "Ring", "new", "sunshine"]) {
      expect((await drawing(word)).body, word).toEqual({
        matched: false,
        word,
        reason: "no-category",
      });
    }
    expect((await drawing("rings")).body).toMatchObject({ category: "icons:rings", via: "icon" });
    expect((await drawing("news")).body).toMatchObject({ category: "icons:news", via: "icon" });
  });

  it("matches no icon in a Combination word; each part still does", async () => {
    expect((await drawing("lock+cable car")).body).toEqual({
      matched: false,
      word: "lock+cable car",
      reason: "no-category",
    });
    expect((await drawing("cable car")).body).toMatchObject({ category: "icons:cable-car" });
  });
});

/**
 * The v1.0 extension's response check, copied unchanged from
 * apps/extension/src/background/drawings.ts at 60ab35e (the last commit before M8; the function is
 * unchanged since 45d44a9). Copies of v1.0 already installed run this on every answer.
 */
function v10IsAllDrawingsResponse(value: unknown): boolean {
  const record = (v: unknown): Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const isDrawing = (v: unknown): v is QDDrawing => {
    const { strokes } = record(v);
    return (
      Array.isArray(strokes) &&
      strokes.every(
        (stroke: unknown) =>
          Array.isArray(stroke) &&
          stroke.length === 2 &&
          stroke.every(
            (axis: unknown) => Array.isArray(axis) && axis.every((n) => typeof n === "number"),
          ),
      )
    );
  };
  const body = record(value);
  if (body.matched === false) {
    return body.reason === "no-category" || body.reason === "unsupported-language";
  }
  return (
    body.matched === true &&
    typeof body.word === "string" &&
    typeof body.category === "string" &&
    typeof body.via === "string" &&
    typeof body.attribution === "string" &&
    Array.isArray(body.drawings) &&
    body.drawings.length > 0 &&
    body.drawings.every(isDrawing)
  );
}

describe("v1.0 copies of the extension (spec 08 §5)", () => {
  it("accept icon answers to all=1, so they draw icon words without an update", async () => {
    for (const word of ["lock", "cable car", "rings"]) {
      expect(v10IsAllDrawingsResponse((await drawing(word, true)).body), word).toBe(true);
    }
  });

  it("still accept Quick, Draw! answers with the new source field", async () => {
    expect(v10IsAllDrawingsResponse((await drawing("cat", true)).body)).toBe(true);
  });
});

describe("every served key", () => {
  it("is drawn by /api/v1/drawing, and /api/v1/resolve agrees on source, category and via", async () => {
    const keys = index.keys;
    expect(keys).toHaveLength(iconIndex.keys.length);
    const mismatches: string[] = [];
    let icons = 0;
    for (let i = 0; i < keys.length; i += MAX_RESOLVE_WORDS) {
      const batch = keys.slice(i, i + MAX_RESOLVE_WORDS);
      const results = await resolve(batch);
      for (const [j, key] of batch.entries()) {
        const { body } = await drawing(key);
        const result = results[j]!;
        if (!body.matched || !result.drawable) {
          mismatches.push(`${key}: not drawable`);
          continue;
        }
        const same =
          result.source === body.source &&
          result.category === body.category &&
          result.via === body.via;
        if (!same) mismatches.push(`${key}: resolve ${JSON.stringify(result)}`);
        if (body.source === "icons") {
          icons++;
          // A key is its own exact form, so it never lands on another key.
          if (body.category !== `icons:${key}`) mismatches.push(`${key}: ${body.category}`);
          const entry = bucketEntry(key)!;
          if (body.drawing.id !== `${entry.set}:${entry.icon}`) mismatches.push(`${key}: id`);
        }
      }
    }
    expect(mismatches).toEqual([]);
    // The keys Quick, Draw! rules 1–4 take ("cat", "t-shirt"…) stay Quick, Draw!'s.
    expect(icons).toBeGreaterThan(4500);
  }, 60_000);
});

describe("loadIcon", () => {
  it("gives a served key's drawing and set, and refuses keys it doesn't serve", async () => {
    const first = await loadIcon("lock");
    expect(first.set.prefix).toBe("lucide");
    expect((await loadIcon("rings")).drawing.id).toMatch(/^[a-z]+:rings$/);
    await expect(loadIcon("lock-not-a-key")).rejects.toThrow(/No icon for lock-not-a-key/);
    await expect(loadIcon("")).rejects.toThrow(/Not an icon key/);
    await expect(loadIcon("../index")).rejects.toThrow(/Not an icon key/);
  });
});
