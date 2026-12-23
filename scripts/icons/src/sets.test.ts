import { describe, expect, it } from "vitest";
import { iconKey } from "@autosketch/shared";
import { buildCleanIndex, refuseSet, type IconSet, type IconifyInfo } from "./sets";

const body = '<path d="M0 0h1"/>';
const info: IconifyInfo = {
  name: "Fake",
  author: { name: "Someone" },
  license: { title: "MIT", spdx: "MIT" },
};

function fakeSet(
  icons: Record<string, { hidden?: boolean }>,
  extra: { metadata?: IconSet["metadata"]; aliases?: IconSet["json"]["aliases"] } = {},
): IconSet {
  return {
    info,
    metadata: extra.metadata ?? {},
    json: {
      prefix: "fake",
      icons: Object.fromEntries(Object.entries(icons).map(([k, v]) => [k, { body, ...v }])),
      ...(extra.aliases === undefined ? {} : { aliases: extra.aliases }),
    },
  };
}

describe("refuseSet", () => {
  it("accepts the permissive licences and refuses the rest, logos and colour sets", () => {
    expect(refuseSet(info)).toBeNull();
    for (const spdx of ["ISC", "Apache-2.0", "CC-BY-3.0", "CC-BY-4.0", "CC0-1.0"]) {
      expect(refuseSet({ ...info, license: { title: spdx, spdx } })).toBeNull();
    }
    expect(refuseSet({ ...info, license: { title: "GPL", spdx: "GPL-3.0" } })).toMatch(/allowlist/);
    expect(refuseSet({ ...info, license: { title: "CC BY-SA", spdx: "CC-BY-SA-4.0" } })).toMatch(
      /allowlist/,
    );
    for (const spdx of ["CC-BY-SA-3.0", "CC-BY-NC-3.0", "CC-BY-ND-3.0", "OFL-1.1"]) {
      expect(refuseSet({ ...info, license: { title: spdx, spdx } }), spdx).toMatch(/allowlist/);
    }
    expect(refuseSet({ ...info, license: { title: "Custom" } })).toMatch(/no SPDX/);
    expect(refuseSet({ ...info, category: "Logos" })).toMatch(/brand/);
    expect(refuseSet({ ...info, palette: true })).toMatch(/multicolour/);
  });
});

describe("buildCleanIndex", () => {
  it("leaves out hidden icons, brand- and -logo names, and icons in a brand category", () => {
    const set = fakeSet(
      {
        cat: {},
        github: { hidden: true },
        "brand-apple": {},
        "apple-logo": {},
        apple: {},
        slack: {},
      },
      { metadata: { categories: { Brands: ["slack"], Food: ["apple"] } } },
    );
    expect([...buildCleanIndex(set, { prefix: "fake", styles: [""] }).keys()]).toEqual([
      "apple",
      "cat",
    ]);
  });

  it("knows MDI's brand category, and no other category that only mentions brands", () => {
    const set = fakeSet(
      { twitch: {}, cat: {}, sign: {} },
      { metadata: { categories: { "Brand / Logo": ["twitch"], "Branding ideas": ["sign"] } } },
    );
    expect([...buildCleanIndex(set, { prefix: "fake", styles: [""] }).keys()]).toEqual([
      "cat",
      "sign",
    ]);
  });

  it("strips style suffixes and takes the configured style first (Material: outline, then plain)", () => {
    const set = fakeSet(
      {
        pets: {},
        "pets-outline": {},
        "pets-rounded": {},
        boy: {},
        "boy-sharp": {},
        "only-rounded-rounded": {},
      },
      {
        metadata: {
          suffixes: { "": "Regular", outline: "Outline", rounded: "Rounded", sharp: "Sharp" },
        },
      },
    );
    const index = buildCleanIndex(set, { prefix: "fake", styles: ["outline", ""] });
    expect(Object.fromEntries([...index].map(([k, v]) => [k, v.icon]))).toEqual({
      pets: "pets-outline",
      boy: "boy",
    });
  });

  it("treats extra style suffixes (Tabler's -filled) as styles, not names", () => {
    const set = fakeSet({ heart: {}, "heart-filled": {}, "star-filled": {} });
    const index = buildCleanIndex(set, {
      prefix: "fake",
      styles: [""],
      extraStyleSuffixes: ["filled"],
    });
    expect([...index.keys()]).toEqual(["heart"]);
  });

  it("follows aliases, but not hidden or transformed ones", () => {
    const set = fakeSet(
      { house: {} },
      {
        aliases: {
          home: { parent: "house" },
          hut: { parent: "home" },
          "house-flipped": { parent: "house", hFlip: true },
          old: { parent: "house", hidden: true },
        },
      },
    );
    const index = buildCleanIndex(set, { prefix: "fake", styles: [""] });
    expect(Object.fromEntries(index)).toEqual({
      home: { icon: "house", viaAlias: true },
      house: { icon: "house", viaAlias: false },
      hut: { icon: "house", viaAlias: true },
    });
  });
});

describe("iconKey", () => {
  it("normalizes like the word resolver (spec 04 §3)", () => {
    expect(iconKey("  Café   Crème! ")).toBe("cafe-creme");
  });
});
