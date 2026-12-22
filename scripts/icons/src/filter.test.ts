import { describe, expect, it } from "vitest";
import {
  describeExclusion,
  letteringToken,
  makeFilter,
  readLetteringList,
  SYMBOLIC_CATEGORIES,
} from "./filter";
import type { UpstreamMeta } from "./upstream";

function meta(icons: Record<string, string[]>): UpstreamMeta {
  return {
    source: "test",
    icons: new Map(Object.entries(icons).map(([k, categories]) => [k, { categories, tags: [] }])),
  };
}

describe("letteringToken", () => {
  it("finds single letters, numbers, codes and lettering words", () => {
    expect(letteringToken("a-b")).toBe("a");
    expect(letteringToken("letter-x")).toBe("letter");
    expect(letteringToken("24-hours")).toBe("24");
    expect(letteringToken("123")).toBe("123");
    expect(letteringToken("device-3d-camera")).toBe("3d");
    expect(letteringToken("signal-4g")).toBe("4g");
    expect(letteringToken("file-type-pdf")).toBe("pdf");
    expect(letteringToken("virtual-reality")).toBeNull(); // only the lettering list knows (VR)
    expect(letteringToken("currency")).toBe("currency");
    expect(letteringToken("bitcoin")).toBe("bitcoin");
  });

  it("doesn't count variant numbers, sizes or letters that name a shape", () => {
    expect(letteringToken("rows-2")).toBeNull();
    expect(letteringToken("grid-3x3")).toBeNull();
    expect(letteringToken("t-shirt")).toBeNull();
    expect(letteringToken("x-ray")).toBeNull();
    expect(letteringToken("lock")).toBeNull();
    expect(letteringToken("fire-extinguisher")).toBeNull();
  });
});

describe("makeFilter", () => {
  const upstream = {
    tabler: meta({ lock: ["System"], cat: ["Animals"], parking: ["Map"] }),
    lucide: meta({
      check: ["notifications"],
      bell: ["account", "notifications"],
      lock: ["security"],
    }),
    ph: meta({ bell: ["objects", "system"], list: ["system", "editor"] }),
  };
  const filter = makeFilter(upstream, { "tabler:parking": "the letter P" });

  it("drops an icon when every one of its categories is symbolic for its set", () => {
    expect(filter("tabler", "lock")).toEqual({ kind: "category", categories: ["System"] });
    expect(filter("lucide", "bell")).toEqual({
      kind: "category",
      categories: ["account", "notifications"],
    });
    expect(filter("ph", "list")).toMatchObject({ kind: "category" });
  });

  it("keeps an icon that has a concrete category too, or none of the symbolic ones", () => {
    expect(filter("ph", "bell")).toBeNull(); // objects + system
    expect(filter("tabler", "cat")).toBeNull();
    expect(filter("lucide", "lock")).toBeNull();
  });

  it("uses the set's own list: a category name means nothing in another set", () => {
    expect(SYMBOLIC_CATEGORIES.tabler).toContain("System");
    expect(SYMBOLIC_CATEGORIES.ph).not.toContain("System"); // Phosphor's is "system"
  });

  it("drops icons on the lettering list and icons whose names show lettering", () => {
    expect(filter("tabler", "parking")).toEqual({ kind: "lettering", why: "shows the letter P" });
    expect(filter("tabler", "letter-a")).toEqual({ kind: "lettering", why: 'name has "letter"' });
  });

  it("applies only the lettering rules to icons or sets without upstream metadata", () => {
    expect(filter("tabler", "unknown-icon")).toBeNull();
    expect(filter("iconoir", "lock")).toBeNull();
    expect(filter("iconoir", "number-1")).toMatchObject({ kind: "lettering" });
  });

  it("describes each reason", () => {
    expect(describeExclusion({ kind: "category", categories: ["text", "files"] })).toBe(
      "category text + files",
    );
    expect(describeExclusion({ kind: "lettering", why: "shows VR" })).toBe("lettering: shows VR");
  });
});

describe("data/lettering.json", () => {
  it("is valid, and every entry names a set's icon and what it shows", async () => {
    const list = await readLetteringList();
    expect(Object.keys(list).length).toBeGreaterThan(0);
    for (const [id, why] of Object.entries(list)) {
      expect(id).toMatch(/^(tabler|lucide|ph):[a-z0-9-]+$/);
      expect(why).not.toBe("");
    }
  });
});
