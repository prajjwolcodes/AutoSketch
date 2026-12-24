import { ALIKE_DISTANCE, differenceOrder, type Stroke } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { parseAnswers } from "./answers";
import { buildIconData, setInfo } from "./build";
import { analyzeWords, type LoadedSet } from "./coverage";
import { emptyDenyList, formatDenyList, type DenyList } from "./deny";
import { makeFilter } from "./filter";
import { CLIENT, json, renderReviewPage } from "./preview";
import { reviewLogic } from "./review-client";
import { buildReview, type ReviewMeta } from "./review-data";
import { cardTags, checkTagLogic, TAG_LOGIC, type TagCard } from "./review-tags";
import { buildCleanIndex, type IconSet } from "./sets";
import { shippedFromBuild } from "./shipped";
import type { UpstreamMeta } from "./upstream";

const path = (d: string) => `<path fill="none" stroke="#000" d="${d}"/>`;
const square = path("M2 2h20v20H2z");
/** Unlike the square: a cross, and three bars. */
const cross = path("M2 2 22 22M22 2 2 22");
const bars = path("M4 2v20M12 2v20M20 2v20");
function fakeSet(prefix: string, names: string[], bodies: Record<string, string> = {}): LoadedSet {
  const set: IconSet = {
    info: {
      name: `Set ${prefix}`,
      version: "1.0.0",
      author: { name: "A" },
      license: { title: "MIT", spdx: "MIT", url: `https://example.com/${prefix}/LICENSE` },
    },
    metadata: {},
    json: {
      prefix,
      width: 24,
      height: 24,
      icons: Object.fromEntries(names.map((n) => [n, { body: bodies[n] ?? square }])),
    },
  };
  return {
    config: { prefix, styles: [""] },
    set,
    index: buildCleanIndex(set, { prefix, styles: [""] }),
  };
}
function meta(icons: Record<string, string[]>): UpstreamMeta {
  return {
    source: "test",
    icons: new Map(Object.entries(icons).map(([k, categories]) => [k, { categories, tags: [] }])),
  };
}

const sets = [
  fakeSet("tabler", ["lock", "search", "steering-wheel", "tool", "tools", "trophy", "kitten"]),
  fakeSet("lucide", ["lock", "steering-wheel", "trophy"], { trophy: cross }),
  fakeSet("ph", ["steering-wheel", "trophy"], { "steering-wheel": bars, trophy: bars }),
];
const filter = makeFilter(
  {
    tabler: meta({ lock: ["System"], search: ["System"], tool: ["System"], tools: ["Design"] }),
    lucide: meta({ lock: ["security"] }),
  },
  {},
);
const WORDS = [
  ...["lock", "search", "steering wheel", "wheel", "cat", "nothing", "tool", "tools"],
  ...["award", "kitten", "trophy cat"],
];
/** Two of the drawings of the category "cat". */
const catDrawings: Stroke[][] = [[[[0, 255], [0, 255]]], [[[0, 128, 255], [255, 0, 255]]]]; // prettier-ignore
/**
 * The word list's results and the page's other inputs, had build-data written these sets with this
 * filter and this deny list: matched as the API would match them.
 */
function run(deny: DenyList = emptyDenyList()) {
  const shipped = shippedFromBuild(
    {
      index: { categories: [{ name: "wheel" }, { name: "cat" }] },
      aliases: {
        aliases: { kitten: "cat", "trophy cat": "wheel" },
        icons: { award: "trophy" },
        deny: [],
      },
    },
    buildIconData({
      sets,
      info: sets.map((s) => setInfo(s, { packageVersion: "1.0.0" })),
      filter,
      lettering: {},
      deny,
    }),
  );
  const meta: ReviewMeta = {
    generatedAt: new Date(0),
    notes: ["Sets: <b>"],
    data: shipped.data,
    answers: parseAnswers({
      version: 1,
      release: "v1.1",
      words: {
        cat: "quickdraw:cat",
        lock: "tabler:lock",
        "steering wheel": "tabler:steering-wheel",
        tool: "tabler:tools",
      },
    }),
    samples: new Map([
      ["cat", catDrawings],
      ["wheel", catDrawings],
    ]),
  };
  const results = analyzeWords(WORDS, sets, shipped, { filter, deny });
  return { results, meta, page: buildReview(results, sets, deny, meta) };
}
const reject = (words: string[], icons: string[] = []): DenyList => ({ version: 1, words, icons });

describe("buildReview", () => {
  const { page } = run();
  const word = (name: string, { words } = page) => words.find((w) => w.word === name)!;

  it("lists the words icons or an alias would draw, by name, with the filter's drops beside them", () => {
    expect(page.words.map((w) => w.word)).toEqual([
      ...["award", "kitten", "lock", "steering wheel", "tool", "tools", "trophy cat"],
    ]);
    const lock = word("lock");
    expect(lock.candidates.map((c) => c.id)).toEqual(["lucide:lock"]);
    expect(lock.ships).toBe("lucide:lock");
    expect(lock.excluded).toMatchObject([
      { candidate: { id: "tabler:lock" }, reason: "category System" },
    ]);
    const steering = word("steering wheel");
    expect(steering).toMatchObject({ key: "steering wheel", beats: "wheel", alias: null });
    // Every icon in line, in order, so a reject shows which takes over.
    expect(steering.candidates.map((c) => c.id)).toEqual([
      "tabler:steering-wheel",
      "lucide:steering-wheel",
      "ph:steering-wheel",
    ]);
  });

  it("has the distances between a word's drawings, by which near-copies are left out", () => {
    const { distances } = word("steering wheel");
    expect(distances.map((row) => row.length)).toEqual([0, 1, 2]);
    expect(distances[1]).toEqual([0]); // the same square in two sets
    expect(distances[2]![0]).toBeGreaterThan(ALIKE_DISTANCE);
    expect(distances[2]![1]).toBe(distances[2]![0]);
  });

  it("shows an alias's target, and what its icons are", () => {
    const award = word("award");
    expect(award).toMatchObject({ alias: "trophy", beats: null, ships: "tabler:trophy" });
    expect(award.candidates).toMatchObject([
      { id: "tabler:trophy", via: "alias", name: "trophy" },
      { id: "lucide:trophy", via: "alias", name: "trophy" },
      { id: "ph:trophy", via: "alias", name: "trophy" },
    ]);
  });

  it("shows a Quick, Draw! alias with some of the category's drawings", () => {
    expect(word("kitten")).toMatchObject({
      alias: "cat",
      ships: "quickdraw:cat",
      candidates: [], // though Tabler has an icon of the name: the alias comes first
      samples: catDrawings,
      beats: null,
    });
    // Rejected, it gets nothing: not its last word's category by rule 5 either.
    expect(word("trophy cat")).toMatchObject({ alias: "wheel", beats: null });
  });

  it("says which rejected words leave a word without a drawing: itself, or its singular", () => {
    expect(word("tool").blockedBy).toEqual(["tool"]);
    expect(word("tools").blockedBy).toEqual(["tools", "tool"]);
    const { page: after } = run(reject(["tool"]));
    expect([word("tool", after).ships, word("tools", after).ships]).toEqual([null, null]);
    // Both keep their icon, for an undo.
    expect(word("tool", after).candidates).toEqual(word("tool").candidates);
    expect(word("tools", after).candidates).toEqual(word("tools").candidates);
  });

  it("keeps a rejected word on the page, with what a click on undo gives back", () => {
    const { page: after } = run(reject(["kitten", "award", "tool"]));
    expect(after.words.map((w) => w.word)).toEqual(page.words.map((w) => w.word));
    expect(word("kitten", after)).toMatchObject({
      ships: null,
      alias: "cat",
      samples: catDrawings,
    });
    expect(word("award", after)).toMatchObject({ ships: null, alias: "trophy" });
    expect(word("award", after).candidates).toHaveLength(3);
    expect(word("tool", after).candidates).toHaveLength(1);
  });

  it("compares each word with the last release", () => {
    const change = (list: typeof page.words) =>
      Object.fromEntries(list.map((w) => [w.word, w.change]));
    expect(page.release).toBe("v1.1");
    expect(change(page.words)).toEqual({
      award: "new",
      "trophy cat": "new",
      kitten: "new",
      lock: "first", // lucide:lock, before that tabler:lock
      "steering wheel": "more", // ph's is another picture, lucide's is a copy
      tool: null,
      tools: "new",
    });
    // Without the other picture there is only one, as before.
    const { page: after } = run(reject([], ["ph:steering-wheel"]));
    expect(word("steering wheel", after).change).toBeNull();
  });

  it("falls through to the plural when the word's own icon is dropped, as the API does (T8.12)", () => {
    const tool = word("tool");
    expect(tool.candidates).toMatchObject([{ id: "tabler:tools", via: "plural", name: "tools" }]);
    expect(tool.ships).toBe("tabler:tools");
    expect(tool.excluded).toMatchObject([{ candidate: { id: "tabler:tool" } }]);
  });

  it("keeps words the filter emptied apart, view only", () => {
    expect(page.dropped.map((w) => w.word)).toEqual(["search"]);
  });

  it("counts what stays drawable without the page: Quick, Draw! words not on it", () => {
    // wheel and cat (rule 1); the page counts its own words, rule 5's fallbacks included.
    expect(page.coverage).toEqual({ listSize: 11, drawableElsewhere: 2 });
    // A rejected one isn't drawn, whatever Quick, Draw! has.
    expect(run(reject(["cat"])).page.coverage).toEqual({ listSize: 11, drawableElsewhere: 1 });
  });

  it("names where pictures come from, by the first part of what ships", () => {
    expect(page.sources).toEqual({
      quickdraw: "Quick, Draw!",
      tabler: "Set tabler",
      lucide: "Set lucide",
      ph: "Set ph",
    });
  });

  it("counts the categories dropped per set", () => {
    const tabler = page.categoryTable.find((t) => t.prefix === "tabler")!;
    expect(tabler.categories.find((c) => c.name === "System")).toEqual({
      name: "System",
      count: 3, // lock, search, tool
    });
  });
});

describe("renderReviewPage", () => {
  const { page } = run(reject(["lock"]));
  const html = renderReviewPage(page);
  const section = (word: string) => {
    const at = html.indexOf(`<section class="word" data-key="${word}"`);
    expect(at).toBeGreaterThan(0);
    return html.slice(at, html.indexOf("</section>", at));
  };

  it("makes each reviewable icon a button carrying its id, and each word its key", () => {
    expect(section("tool")).toContain(
      '<section class="word" data-key="tool" data-word="tool" data-ships="tabler:tools">',
    );
    expect(section("tool")).toContain('<span class="tag">plural: tools</span>');
    expect(section("lock")).toContain(
      '<button type="button" class="cand stroke" data-id="lucide:lock" data-via="exact">',
    );
    expect(section("steering wheel")).toContain(
      'data-blocked-by="steering wheel,steering-wheel" data-beats="wheel" data-ships="tabler:steering-wheel" data-change="more" data-distances="0;',
    );
    expect(section("lock")).toContain('class="reject-word"');
    // What the script needs to know that "tool" also stops "tools".
    expect(section("tools")).toContain('data-word="tools" data-blocked-by="tools,tool"');
    expect(section("lock")).not.toContain("data-blocked-by");
  });

  it("rounds distances down, so a near-copy stays one", () => {
    const steering = page.words.find((w) => w.word === "steering wheel")!;
    const close = { ...steering, distances: [[], [ALIKE_DISTANCE - 1e-9], [12.3456, 11]] };
    expect(renderReviewPage({ ...page, words: [close] })).toContain(
      'data-distances="10.999;12.345,11"',
    );
  });

  it("shows an alias's target, and a Quick, Draw! alias as one card without an icon id", () => {
    expect(section("award")).toContain('<span class="alias">→ trophy</span>');
    expect(section("award")).toContain('data-id="ph:trophy" data-via="alias"');
    const kitten = section("kitten");
    expect(kitten).toContain('<span class="alias">→ cat</span>');
    expect(kitten.match(/<button type="button" class="cand/g)).toHaveLength(1);
    expect(kitten).toContain('class="cand samples" data-via="alias"');
    expect(kitten.match(/<use /g)).toHaveLength(catDrawings.length);
    expect(kitten).not.toContain("data-id");
  });

  it("has every picture once, and every reference to one points to it", () => {
    const ids = [...html.matchAll(/<g id="(p\d+)"/g)].map((m) => m[1]);
    const used = [...html.matchAll(/<use href="#(p\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(used)).toEqual(new Set(ids));
    // The category "cat" serves "kitten" and, as this test has it, "wheel" the same drawings.
    expect(used.length).toBeGreaterThan(ids.length - 1);
  });

  it("starts with what is new, and says how many words each choice has", () => {
    expect(html).toContain('<option value="new" selected>new since v1.1 (4)</option>');
    expect(html).toContain('<option value="first">another first picture than in v1.1 (0)</option>');
    expect(html).toContain('<option value="all">all words (7)</option>');
    const old = { ...page, words: page.words.filter((w) => w.change !== "new") };
    expect(renderReviewPage(old)).toContain('<option value="all" selected>all words (3)</option>');
  });

  it("shows dropped words without buttons, with the reason", () => {
    const dropped = html.slice(html.indexOf('<details class="dropped">'));
    expect(dropped).toContain("search");
    expect(dropped).toContain("category System");
    expect(dropped).not.toContain('class="cand stroke" data-id');
  });

  it("embeds the deny list and escapes text", () => {
    expect(html).toContain('"list":{"version":1,"words":["lock"],"icons":[]}');
    expect(html).toContain("Sets: &lt;b&gt;");
  });

  it("keeps embedded JSON from closing its script element", () => {
    expect(json({ word: "</script><script>alert(1)</script>" })).not.toContain("</script>");
    expect(JSON.parse(json({ a: "</script>" }))).toEqual({ a: "</script>" });
  });
});

describe("cardTags", () => {
  /** `own` and `alias` cards at places on a line: the distance is that between their places. */
  const own = (at: number, rejected = false) => ({ at, alias: false, rejected });
  const alias = (at: number, rejected = false) => ({ at, alias: true, rejected });
  const tags = (cards: (TagCard & { at: number })[], run = cardTags) =>
    run(cards, (i, j) => Math.abs(cards[i]!.at - cards[j]!.at), differenceOrder);

  const cases: [string, (TagCard & { at: number })[], ReturnType<typeof cardTags>][] = [
    ["no cards", [], []],
    ["one card", [own(0)], [{ tag: "used" }]],
    [
      "the first stays first, then the one least like those shown",
      [own(0), own(20), own(50)],
      [{ tag: "used" }, { tag: "another", number: 2 }, { tag: "another", number: 1 }],
    ],
    [
      "a near-copy is left out, and says which it looks like",
      [own(0), own(40), own(45), own(5)],
      [
        { tag: "used" },
        { tag: "alike", like: 2 },
        { tag: "another", number: 1 },
        { tag: "alike", like: 0 },
      ],
    ],
    [
      "a rejected card makes way for the next, and for its near-copy",
      [own(0, true), own(5), own(40)],
      [{ tag: "rejected" }, { tag: "used" }, { tag: "another", number: 1 }],
    ],
    [
      "an alias's icons wait until no icon of the word's own name is left",
      [own(0), alias(40), alias(80, true)],
      [{ tag: "used" }, { tag: "spare" }, { tag: "rejected" }],
    ],
    [
      "then they are used",
      [own(0, true), alias(40), alias(80)],
      [{ tag: "rejected" }, { tag: "used" }, { tag: "another", number: 1 }],
    ],
    ["all rejected", [own(0, true)], [{ tag: "rejected" }]],
  ];

  it.each(cases)("%s", (_name, cards, expected) => {
    expect(tags(cards)).toEqual(expected);
  });

  it("gives the same in the page, from the text it embeds (TAG_LOGIC)", () => {
    const page = new Function(
      `"use strict"; ${TAG_LOGIC}; return { cardTags, differenceOrder };`,
    )() as {
      cardTags: typeof cardTags;
      differenceOrder: typeof differenceOrder;
    };
    expect(page.cardTags).not.toBe(cardTags);
    const inPage: typeof cardTags = (cards, distance) =>
      page.cardTags(cards, distance, page.differenceOrder);
    for (const [, cards, expected] of cases) expect(tags(cards, inPage)).toEqual(expected);
    expect(renderReviewPage(run().page)).toContain(TAG_LOGIC);
  });

  it("stops the page from being made when that text doesn't run on its own", () => {
    expect(() => checkTagLogic()).not.toThrow();
    expect(() => checkTagLogic(TAG_LOGIC.replace("ALIKE_DISTANCE =", "OTHER ="))).toThrow();
    expect(() =>
      checkTagLogic(TAG_LOGIC.replace('"used"', '"spare"').replace("'used'", "'spare'")),
    ).toThrow(/tag rules/);
  });
});

describe("the page's rules for its list (reviewLogic)", () => {
  type List = { words: string[]; icons: string[] };
  // The same code the page runs, taken from the string it embeds.
  const logic = reviewLogic(CLIENT.keys);
  const { mergeChanges, restoreDraft, format } = new Function(
    `${logic}; return { mergeChanges, restoreDraft, format };`,
  )() as {
    mergeChanges(current: List, base: List, state: List): List;
    restoreDraft(text: string, current: List): List;
    format(list: List): string;
  };
  const list = (icons: string[], words: string[] = []): List => ({ words, icons });
  const reviewed = list(["lucide:cast", "tabler:lane"], ["new", "ring"]);

  it("the page embeds them", () => {
    expect(renderReviewPage(run().page)).toContain(logic.trim());
  });

  it("writes the same file as the review server does", () => {
    for (const some of [list([]), reviewed, list(["ph:seal"], ['a "quoted" word'])])
      expect(format(some)).toBe(formatDenyList({ version: 1, ...some }));
  });

  it("a page that loaded the empty list keeps the newer rejects it never saw (the 2026-12-23 loss)", () => {
    // Another tab saved `reviewed`; this page loaded the empty list and rejected tabler:robot.
    expect(mergeChanges(reviewed, list([]), list(["tabler:robot"]))).toEqual(
      list(["lucide:cast", "tabler:lane", "tabler:robot"], ["new", "ring"]),
    );
  });

  it("applies undone rejects too, and leaves everything else as the newer list has it", () => {
    const base = list(["lucide:cast", "tabler:lane"]);
    const state = list(["tabler:lane"], ["ring"]); // restored lucide:cast, rejected the word ring
    const current = list(["lucide:cast", "ph:seal", "tabler:lane"], ["new"]);
    expect(mergeChanges(current, base, state)).toEqual(
      list(["ph:seal", "tabler:lane"], ["new", "ring"]),
    );
  });

  it("no changes: the newer list as it is", () => {
    expect(mergeChanges(reviewed, list([]), list([]))).toEqual(reviewed);
  });

  it("restores a draft by applying its changes to the current list", () => {
    const draft = JSON.stringify({ version: 2, base: list([]), state: list(["tabler:robot"]) });
    expect(restoreDraft(draft, reviewed)).toEqual(
      list(["lucide:cast", "tabler:lane", "tabler:robot"], ["new", "ring"]),
    );
  });

  it("an old draft without its base only adds, so it can't undo newer rejects", () => {
    const old = JSON.stringify(list(["tabler:robot"]));
    expect(restoreDraft(old, reviewed)).toEqual(
      list(["lucide:cast", "tabler:lane", "tabler:robot"], ["new", "ring"]),
    );
  });

  it("refuses anything that isn't a draft", () => {
    expect(() => restoreDraft('{"version":2,"base":{}}', reviewed)).toThrow();
    expect(() => restoreDraft('"text"', reviewed)).toThrow();
    expect(() => restoreDraft("{", reviewed)).toThrow();
  });
});
