import { describe, expect, it } from "vitest";
import {
  describeExclusion,
  letteringToken,
  makeFilter,
  readLetteringList,
  SYMBOLIC_CATEGORIES,
} from "./filter";
import { SETS } from "./sets";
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
    expect(letteringToken("file-pdf")).toBe("pdf");
    expect(letteringToken("file-type-docx")).toBe("type"); // "docx" isn't in the list, "type" is
    expect(letteringToken("virtual-reality")).toBeNull(); // only the lettering list knows (VR)
    expect(letteringToken("currency")).toBe("currency");
    expect(letteringToken("bitcoin")).toBe("bitcoin");
  });

  it("knows the words the look over the whole index found (v1.2)", () => {
    const words =
      "cent celsius dram fahrenheit http lambda lte monero naira pound taka tenge".split(" ");
    for (const word of words) {
      expect(letteringToken(word), word).toBe(word);
      expect(letteringToken(`circle-${word}-2`), word).toBe(word);
    }
    // Whole tokens only: a word that has one inside it isn't lettering.
    for (const name of ["prototype", "century", "compound", "dramatic-mask"]) {
      expect(letteringToken(name), name).toBeNull();
    }
  });

  it("doesn't count variant numbers, sizes or letters that name a shape", () => {
    expect(letteringToken("rows-2")).toBeNull();
    expect(letteringToken("grid-3x3")).toBeNull();
    expect(letteringToken("t-shirt")).toBeNull();
    expect(letteringToken("x-ray")).toBeNull();
    expect(letteringToken("t-rex")).toBeNull();
    expect(letteringToken("jack-o-lantern")).toBeNull();
    expect(letteringToken("t-rex-a")).toBe("t"); // the whole name only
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
  const makeIt = (allow?: ReadonlySet<string>) =>
    makeFilter(upstream, { "tabler:parking": "the letter P" }, allow);
  /** By the icon's own name, unless another is given. */
  const filter = (prefix: string, icon: string, name = icon) => makeIt()(prefix, icon, name);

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

  it("a name on the allow list passes the category rule, and only that rule", () => {
    const allowed = makeIt(new Set(["tabler:lock", "tabler:parking", "tabler:letter-a"]));
    expect(allowed("tabler", "lock", "lock")).toBeNull();
    // By the name it is used for: the icon's other names are still dropped.
    expect(allowed("tabler", "lock", "padlock")).toMatchObject({ kind: "category" });
    expect(makeIt(new Set(["tabler:padlock"]))("tabler", "lock", "padlock")).toBeNull();
    expect(allowed("lucide", "check", "check")).toMatchObject({ kind: "category" });
    expect(allowed("tabler", "parking", "parking")).toMatchObject({ kind: "lettering" });
    expect(allowed("tabler", "letter-a", "letter-a")).toMatchObject({ kind: "lettering" });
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
      expect(SETS.map((s) => s.prefix)).toContain(id.split(":")[0]);
      expect(why).not.toBe("");
    }
  });
});
