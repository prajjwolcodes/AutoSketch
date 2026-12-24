import { readFile } from "node:fs/promises";
import type { IconBucket, IconSetInfo, Stroke } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import {
  creditArtists,
  matchAuthors,
  parseArtists,
  readAuthorList,
  type AuthorList,
} from "./authors";
import { ICONS_DIR } from "./build";
import { iconDrawing } from "./icon-drawing";
import { NOTICE_NAME, parseNotice } from "./notice";
import { loadSet, type IconifyJson } from "./sets";

const LICENCE = `Icons provided under the Creative Commons 3.0 BY or CC0 if mentioned below.

- Lorc, http://lorcblog.blogspot.com
- HeavenlyDog, http://www.gnomosygoblins.blogspot.com
- Skoll
- Andy Meneely, http://www.se.rit.edu/~andy/
- Viscious Speed, http://viscious-speed.deviantart.com - CC0
- Zeromancer - CC0
- Lucas

Please, include a mention "Icons made by {author}" in your derivative work.
`;

describe("parseArtists", () => {
  it("reads each name, with its address and CC0 where they are given", () => {
    const expected = [
      { name: "Lorc", url: "http://lorcblog.blogspot.com" },
      { name: "HeavenlyDog", url: "http://www.gnomosygoblins.blogspot.com" },
      { name: "Skoll" },
      { name: "Andy Meneely", url: "http://www.se.rit.edu/~andy/" },
      {
        name: "Viscious Speed",
        url: "http://viscious-speed.deviantart.com",
        licence: "CC0-1.0",
      },
      { name: "Zeromancer", licence: "CC0-1.0" },
      { name: "Lucas" },
    ];
    expect(parseArtists(LICENCE)).toEqual(expected);
    expect(parseArtists(LICENCE.replace(/\n/g, "\r\n"))).toEqual(expected);
  });
});

describe("matchAuthors", () => {
  const SQUARE = "M100 100h300v300H100z";
  const CORNER = "M100 100h300v20H120v280h-20z";
  const file = (path: string, d: string) => ({
    path: `icons-82d9488/${path}.svg`,
    data: Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">` +
        `<path d="M0 0h512v512H0z"/><path fill="#fff" d="${d}"/></svg>`,
    ),
  });
  const licence = { path: "icons-82d9488/license.txt", data: Buffer.from(LICENCE) };
  const set = (icons: Record<string, string>, hidden: string[] = []): IconifyJson => ({
    prefix: "game-icons",
    width: 512,
    height: 512,
    icons: Object.fromEntries(
      Object.entries(icons).map(([name, d]) => [
        name,
        {
          body: d.startsWith("<") ? d : `<path fill="currentColor" d="${d}"/>`,
          ...(hidden.includes(name) ? { hidden: true } : {}),
        },
      ]),
    ),
  });

  it("takes the folder's artist, by the names in license.txt", () => {
    const found = matchAuthors(
      [licence, file("lorc/box", SQUARE), file("andymeneely/corner", CORNER)],
      set({ corner: CORNER, box: SQUARE }),
    );
    expect(found).toEqual({
      artists: {
        andymeneely: { name: "Andy Meneely", url: "http://www.se.rit.edu/~andy/" },
        lorc: { name: "Lorc", url: "http://lorcblog.blogspot.com" },
      },
      icons: { box: "lorc", corner: "andymeneely" },
    });
    expect(Object.keys(found.icons)).toEqual(["box", "corner"]);
  });

  it("knows a folder spelled otherwise, and the two that license.txt doesn't name so", () => {
    const { artists } = matchAuthors(
      [
        licence,
        file("heavenly-dog/a", SQUARE),
        file("lucasms/b", SQUARE),
        file("various-artists/c", SQUARE),
      ],
      set({ a: SQUARE, b: SQUARE, c: SQUARE }),
    );
    expect(artists["heavenly-dog"]?.name).toBe("HeavenlyDog");
    expect(artists.lucasms).toEqual({ name: "Lucas" });
    expect(artists["various-artists"]).toMatchObject({
      name: "Various artists",
      licence: "CC0-1.0",
    });
  });

  it("tells two artists' icons of one name apart by the drawing", () => {
    const files = [licence, file("lorc/key", CORNER), file("skoll/key", SQUARE)];
    expect(matchAuthors(files, set({ key: SQUARE })).icons).toEqual({ key: "skoll" });
    expect(matchAuthors(files, set({ key: CORNER })).icons).toEqual({ key: "lorc" });
  });

  it("stops when no file draws the same, or two do, or the folder's artist isn't known", () => {
    expect(() => matchAuthors([licence, file("lorc/key", CORNER)], set({ key: SQUARE }))).toThrow(
      "key: 0 files in the repository draw the same, expected 1",
    );
    expect(() => matchAuthors([licence], set({ key: SQUARE }))).toThrow("key: 0 files");
    const twice = [licence, file("lorc/key", SQUARE), file("skoll/key", SQUARE)];
    expect(() => matchAuthors(twice, set({ key: SQUARE }))).toThrow("key: 2 files");
    expect(() => matchAuthors([licence, file("badges/key", SQUARE)], set({ key: SQUARE }))).toThrow(
      'key: who is "badges"? Not in license.txt',
    );
    expect(() => matchAuthors([file("lorc/key", SQUARE)], set({ key: SQUARE }))).toThrow(
      "no license.txt",
    );
  });

  it("leaves out what is never served: hidden icons, and ones the converter can't draw", () => {
    const files = [licence, file("lorc/box", SQUARE)];
    const icons = { box: SQUARE, old: SQUARE, odd: "<defs/>" };
    expect(matchAuthors(files, set(icons, ["old"])).icons).toEqual({ box: "lorc" });
  });
});

describe("creditArtists", () => {
  const info = (prefix: string, licence: string): IconSetInfo => ({
    prefix,
    name: prefix.toUpperCase(),
    version: "1.0.0",
    package: `@iconify-json/${prefix}@1.0.0`,
    author: "A",
    licence,
    licenceUrl: "https://example.com/LICENSE",
    attribution: `${prefix} by A, ${licence}`,
  });
  const strokes: Stroke[] = [
    [
      [0, 255],
      [0, 255],
    ],
  ];
  const buckets = (keys: Record<string, string[]>): [string, IconBucket][] => {
    const icons = Object.entries(keys).map(([key, ids]) => [
      key,
      ids.map((id) => ({ set: id.split(":")[0]!, icon: id.split(":")[1]!, strokes })),
    ]);
    return [["a", { icons: Object.fromEntries(icons) as IconBucket["icons"] }]];
  };
  const list: AuthorList = {
    version: 1,
    sets: {
      game: {
        source: "https://example.com",
        artists: {
          a: { name: "Zoe", url: "https://zoe.example" },
          b: { name: "Bea" },
          c: { name: "Ann", licence: "CC0-1.0" },
          d: { name: "Nobody" },
        },
        icons: { cat: "a", dog: "a", fox: "b", owl: "c", bat: "d" },
      },
    },
  };
  const sets = [info("tabler", "MIT"), info("game", "CC-BY-3.0")];

  it("counts each artist's different icons, first or further ones: most first, then by name", () => {
    const served = buckets({
      // Here game:cat only comes second: it counts as well, once, and Tabler's icons don't.
      cat: ["tabler:cat", "game:cat"],
      kitty: ["tabler:kitty", "game:cat"],
      dog: ["game:dog"],
      fox: ["game:fox"],
      owl: ["game:owl"],
    });
    const [tabler, game] = creditArtists({ sets, buckets: served }, list);
    expect(tabler).toEqual(sets[0]); // MIT asks for no names
    expect(game).toEqual({
      ...sets[1],
      authors: [
        { name: "Zoe", url: "https://zoe.example", icons: 2 },
        { name: "Ann", licence: "CC0-1.0", icons: 1 },
        { name: "Bea", icons: 1 },
      ],
    });
  });

  it("stops at an icon whose artist isn't known: a new icon, or a CC BY set without a list", () => {
    const served = buckets({ cat: ["game:cat"], emu: ["game:emu"] });
    expect(() => creditArtists({ sets, buckets: served }, list)).toThrow(
      "game:emu: its licence asks for the author, and data/authors.json has none",
    );
    const other = [info("other", "CC-BY-4.0")];
    expect(() =>
      creditArtists({ sets: other, buckets: buckets({ cat: ["other:cat"] }) }, list),
    ).toThrow("other:cat: its licence asks for the author");
  });
});

describe("data/authors.json", () => {
  it("names the artist of every icon of the installed Game Icons that can be drawn", async () => {
    const { json } = await loadSet("game-icons");
    const { icons, artists } = (await readAuthorList()).sets["game-icons"]!;
    const drawable = Object.keys(json.icons).filter(
      (name) => json.icons[name]?.hidden !== true && iconDrawing(json, name).ok,
    );
    expect(Object.keys(icons)).toEqual(drawable.sort());
    expect(new Set(Object.values(icons))).toEqual(new Set(Object.keys(artists)));
    // It turns 4,134 icons into drawings: a second on mains power, five and more on battery.
  }, 60_000);

  it("gives the artists as Game Icons' licence in NOTICE.txt does, but for one group", async () => {
    const notice = await readFile(new URL(NOTICE_NAME, ICONS_DIR), "utf8");
    const named = parseArtists(parseNotice(notice).get("game-icons")!.text);
    expect(named).toHaveLength(35);
    const { artists } = (await readAuthorList()).sets["game-icons"]!;
    const others = Object.values(artists).filter(
      (artist) => !named.some((n) => JSON.stringify(n) === JSON.stringify(artist)),
    );
    expect(others.map(({ name }) => name)).toEqual(["Various artists"]);
  });
});
