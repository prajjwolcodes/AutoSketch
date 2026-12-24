// Icon answers (spec 04 §4, spec 08 §2, §5) from GET /api/v1/drawing and GET /api/v1/resolve, against the
// committed icon data in public/data/icons/.
import { readFileSync } from "node:fs";
import {
  iconKey,
  isRejected,
  orderByDifference,
  resolveCategory,
  wordIcons,
  type BucketIcon,
  type IconBucket,
  type IconIndex,
  type OtherDrawing,
  type QDDrawing,
  type ResolveResponse,
} from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { GET as getDrawing } from "../app/api/v1/drawing/route";
import { GET as getResolve } from "../app/api/v1/resolve/route";
import { aliases, categories } from "../lib/drawings";
import { iconIndex, loadIcons } from "../lib/icons";
import { MAX_RESOLVE_WORDS } from "../lib/words";

const files = new Map<string, unknown>();
/** Reads each file only once: "every served key" asks for one of them 9,000 times. */
const read = <T>(path: string): T => {
  if (!files.has(path)) {
    const text = readFileSync(new URL(`../public/data/icons/${path}`, import.meta.url), "utf8");
    files.set(path, JSON.parse(text));
  }
  return files.get(path) as T;
};
const index = read<IconIndex>("index.json");
const bucketIcons = (key: string) => read<IconBucket>(`${key[0]}.json`).icons[key] ?? [];
const idOf = ({ set, icon }: BucketIcon) => `${set}:${icon}`;
/** The answer's fields for one icon. */
const answerFor = (entry: BucketIcon) => {
  const set = index.sets.find((s) => s.prefix === entry.set)!;
  return {
    drawing: { id: idOf(entry), strokes: entry.strokes, width: 256, height: 256 },
    attribution: set.attribution,
    set: {
      prefix: set.prefix,
      name: set.name,
      author: set.author,
      licence: set.licence,
      licenceUrl: set.licenceUrl,
    },
  };
};

/**
 * Any /api/v1/drawing body, loosely typed: each test checks the fields it reads, and the shared
 * types are checked by drawing-response.contract.test.ts.
 */
type Body = {
  matched: boolean;
  drawing: QDDrawing;
  drawings: QDDrawing[];
  others?: OtherDrawing[];
} & Partial<Record<"word" | "category" | "via" | "source" | "attribution" | "reason", string>>;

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
    expect(body).toEqual({
      matched: true,
      word: "lock",
      category: "icons:lock",
      via: "icon",
      source: "icons",
      ...answerFor(bucketIcons("lock")[0]!),
    });
    // Tabler's lock is in its "System" category, so Lucide's is served (spec 08 §2).
    expect(body.drawing.id).toBe("lucide:lock");
    expect(body.attribution).toBe("Lucide by Lucide Contributors, ISC");
  });

  it("all=1: drawings holds the first one alone, with day-long caching", async () => {
    const one = await drawing("Locks");
    const { response, body } = await drawing("Locks", true);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=86400");
    expect(body.drawings).toEqual([one.body.drawing]);
    expect(body).toMatchObject({ word: "Locks", category: "icons:lock", via: "icon" });
    expect("drawing" in body).toBe(false);
  });

  it("all=1: others holds the word's further drawings, in spec 03 §7's order, each with its credit", async () => {
    // "rocket" is a key with several different icons; "rockets" reaches it and isn't one itself.
    expect(index.keys).not.toContain("rockets");
    const icons = bucketIcons("rocket");
    const expected = orderByDifference(icons, (icon) => icon.strokes);
    expect(expected.length).toBeGreaterThan(2);
    const { body } = await drawing("rockets", true);
    expect(body.category).toBe("icons:rocket");
    expect(body.drawings.map((d) => d.id)).toEqual([idOf(icons[0]!)]);
    expect(body.others).toEqual(expected.slice(1).map(answerFor));
  });

  it("all=1: others takes in the icons of the word's other form, after its own", async () => {
    const lists = ["heart", "hearts"].map(bucketIcons);
    expect(lists.every((list) => list.length > 0)).toBe(true);
    const { body } = await drawing("heart", true);
    expect(body.category).toBe("icons:heart");
    const all = [body.drawings[0]!.id, ...(body.others ?? []).map((o) => o.drawing.id)];
    expect(all).toEqual(wordIcons(lists).map(idOf));
    expect(new Set(all).size).toBe(all.length);
  });

  it("others is left out when there are none, and for one drawing", async () => {
    // A key with one icon, and one whose second icon is a near-copy of its first (spec 03 §7).
    expect(bucketIcons("puppet")).toHaveLength(1);
    expect(bucketIcons("accordion").length).toBeGreaterThan(1);
    for (const word of ["puppet", "accordion", "cat"]) {
      const { body } = await drawing(word, true);
      expect(body.matched, word).toBe(true);
      expect("others" in body, word).toBe(false);
    }
    expect("others" in (await drawing("rocket")).body).toBe(false);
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

  it("answers an icon alias as icon-alias, with its target's drawings (v1.2)", async () => {
    expect(aliases.icons["nasa"]).toBe("rocket");
    const { body } = await drawing("NASA", true);
    const rocket = await drawing("rocket", true);
    expect(body).toEqual({ ...rocket.body, word: "NASA", via: "icon-alias" });
    expect(await resolve(["NASA"])).toEqual([
      {
        word: "NASA",
        drawable: true,
        source: "icons",
        category: "icons:rocket",
        via: "icon-alias",
      },
    ]);
  });

  it("an icon alias beats rule 5, and the alias file's deny list doesn't stop it", async () => {
    expect(resolveCategory("London Eye", categories, aliases)).toEqual({
      category: "eye",
      via: "partial",
    });
    expect((await drawing("London Eye")).body).toMatchObject({ category: "icons:ferris-wheel" });
    expect(aliases.deny).toContain("sea lion");
    expect((await drawing("sea lion")).body).toMatchObject({
      category: "icons:seal",
      via: "icon-alias",
    });
  });

  it("still draws rule 5 where no icon matches", async () => {
    expect(iconKey("Yogi Bear")).toBe("yogi-bear");
    expect(index.keys).not.toContain("yogi-bear");
    expect((await drawing("Yogi Bear")).body).toMatchObject({
      category: "bear",
      via: "partial",
      source: "quickdraw",
    });
  });

  it("draws no word the review rejected, nor its plural, from any source", async () => {
    // "news" isn't the plural of the rejected "new".
    const plurals = index.deniedWords.map((word) => `${word}s`).filter((word) => word !== "news");
    for (const word of [...index.deniedWords, ...plurals]) {
      expect((await drawing(word)).body).toEqual({ matched: false, word, reason: "no-category" });
    }
    expect((await drawing("news")).body).toMatchObject({ category: "icons:news", via: "icon" });
  });

  it("keeps the words of the user's first review rejected, though it could draw them", async () => {
    // T9.6 took "ring" and "sunshine" off the list by mistake. Only the user takes a word off.
    expect(index.keys).toEqual(expect.arrayContaining(["ring", "sunshine", "news"]));
    expect(aliases.aliases).toMatchObject({ sunshine: "sun" });
    const words = ["Ring", "rings", "sunshine", "Sunshines", "new"];
    const drawable = await resolve([...words, "news"]);
    expect(drawable.map((r) => r.drawable)).toEqual([...words.map(() => false), true]);
  });

  it("matches no icon in a Combination word; each part still does, unless it is rejected", async () => {
    expect((await drawing("lock+cable car")).body).toEqual({
      matched: false,
      word: "lock+cable car",
      reason: "no-category",
    });
    expect((await drawing("cable car")).body).toMatchObject({ category: "icons:cable-car" });
    // The extension asks for "cable car+ring" as these two.
    expect((await resolve(["cable car", "ring"])).map((r) => r.drawable)).toEqual([true, false]);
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
    // With further drawings in `others`, and by an alias, too: v1.0 ignores what it doesn't know.
    for (const word of ["lock", "cable car", "rockets", "NASA"]) {
      expect(v10IsAllDrawingsResponse((await drawing(word, true)).body), word).toBe(true);
    }
  });

  it("still accept Quick, Draw! answers with the new source field", async () => {
    expect(v10IsAllDrawingsResponse((await drawing("cat", true)).body)).toBe(true);
  });
});

describe("every served key", () => {
  it("is drawn by /api/v1/drawing, and /api/v1/resolve agrees; one the user rejected as a word isn't", async () => {
    const keys = index.keys;
    expect(keys).toHaveLength(iconIndex.keys.length);
    const deniedWords = new Set(index.deniedWords);
    const mismatches: string[] = [];
    let icons = 0;
    for (let i = 0; i < keys.length; i += MAX_RESOLVE_WORDS) {
      const batch = keys.slice(i, i + MAX_RESOLVE_WORDS);
      const results = await resolve(batch);
      for (const [j, key] of batch.entries()) {
        const { body } = await drawing(key);
        const result = results[j]!;
        if (isRejected(key, deniedWords)) {
          if (body.matched || result.drawable) mismatches.push(`${key}: rejected, but drawn`);
          continue;
        }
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
          if (body.drawing.id !== idOf(bucketIcons(key)[0]!)) mismatches.push(`${key}: id`);
        }
      }
    }
    expect(mismatches).toEqual([]);
    // The keys Quick, Draw! rules 1–4 take ("cat", "t-shirt"…) stay Quick, Draw!'s.
    expect(icons).toBeGreaterThan(8500);
  }, 60_000);
});

describe("loadIcons", () => {
  it("gives a word's first drawing and set, and the further ones", async () => {
    const { first, others } = await loadIcons(["lock"]);
    expect(first.set.prefix).toBe("lucide");
    expect(first.drawing.id).toBe("lucide:lock");
    expect(others().map((o) => o.drawing.id)).not.toContain("lucide:lock");
    // The second key's icons come after the first's.
    const two = await loadIcons(["puppet", "rocket"]);
    expect(two.first.drawing.id).toBe("game-icons:puppet");
    expect(two.first.set.prefix).toBe("game-icons");
    expect(two.others().map((o) => o.drawing.id)).toContain("tabler:rocket");
  });

  it("refuses keys it doesn't serve", async () => {
    await expect(loadIcons(["lock-not-a-key"])).rejects.toThrow(/No icon for lock-not-a-key/);
    await expect(loadIcons(["lock", "lock-not-a-key"])).rejects.toThrow(/lock-not-a-key/);
    await expect(loadIcons([""])).rejects.toThrow(/Not an icon key/);
    await expect(loadIcons(["../index"])).rejects.toThrow(/Not an icon key/);
    await expect(loadIcons([])).rejects.toThrow(/No keys/);
  });
});
