import { describe, expect, it } from "vitest";
import { buildIconData, setInfo } from "./build";
import { analyzeWords, type LoadedSet } from "./coverage";
import { emptyDenyList } from "./deny";
import { makeFilter } from "./filter";
import { json, renderReviewPage, REVIEW_LOGIC } from "./preview";
import { buildReview } from "./review-data";
import { buildCleanIndex, type IconSet } from "./sets";
import { shippedFromBuild } from "./shipped";
import type { UpstreamMeta } from "./upstream";

const square = '<path fill="none" stroke="#000" d="M2 2h20v20H2z"/>';
function fakeSet(prefix: string, names: string[]): LoadedSet {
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
      icons: Object.fromEntries(names.map((n) => [n, { body: square }])),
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
  fakeSet("tabler", ["lock", "search", "wheel-chair", "steering-wheel", "tool", "tools"]),
  fakeSet("lucide", ["lock", "steering-wheel"]),
];
const filter = makeFilter(
  {
    tabler: meta({ lock: ["System"], search: ["System"], tool: ["System"], tools: ["Design"] }),
    lucide: meta({ lock: ["security"] }),
  },
  {},
);
// Matched as the API would match them, had build-data written these sets with this filter.
const shipped = shippedFromBuild(
  {
    index: { categories: [{ name: "wheel" }, { name: "cat" }] },
    aliases: { aliases: {}, deny: [] },
  },
  buildIconData({
    sets,
    info: sets.map((s) => setInfo(s, { packageVersion: "1.0.0" })),
    filter,
    lettering: {},
    deny: emptyDenyList(),
  }),
);
const results = analyzeWords(
  ["lock", "search", "steering wheel", "wheel", "cat", "nothing", "tool"],
  sets,
  shipped,
  { filter, deny: emptyDenyList() },
);

describe("buildReview", () => {
  const page = buildReview(results, sets, emptyDenyList(), {
    generatedAt: new Date(0),
    notes: ["n"],
  });

  it("lists words icons would draw, with the filter's drops beside them", () => {
    expect(page.words.map((w) => w.word)).toEqual(["lock", "steering wheel", "tool"]);
    const lock = page.words[0]!;
    expect(lock.candidates.map((c) => c.id)).toEqual(["lucide:lock"]);
    expect(lock.ships).toBe("lucide:lock");
    expect(lock.excluded).toMatchObject([
      { candidate: { id: "tabler:lock" }, reason: "category System" },
    ]);
    expect(page.words[1]).toMatchObject({ key: "steering wheel", beats: "wheel" });
    // Every icon in line, in order, so a reject shows which takes over.
    expect(page.words[1]!.candidates.map((c) => c.id)).toEqual([
      "tabler:steering-wheel",
      "lucide:steering-wheel",
    ]);
  });

  it("falls through to the plural when the word's own icon is dropped, as the API does (T8.12)", () => {
    const tool = page.words[2]!;
    expect(tool.candidates).toMatchObject([{ id: "tabler:tools", via: "plural", name: "tools" }]);
    expect(tool.ships).toBe("tabler:tools");
    expect(tool.excluded).toMatchObject([{ candidate: { id: "tabler:tool" } }]);
  });

  it("keeps words the filter emptied apart, view only", () => {
    expect(page.dropped.map((w) => w.word)).toEqual(["search"]);
  });

  it("counts what stays drawable without the page: Quick, Draw! words not on it", () => {
    // wheel and cat (rule 1); steering wheel is on the page (it would fall back to rule 5).
    expect(page.coverage).toEqual({ listSize: 7, drawableElsewhere: 2 });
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
  const page = buildReview(
    results,
    sets,
    { version: 1, words: ["lock"], icons: [] },
    {
      generatedAt: new Date(0),
      notes: ["Sets: <b>"],
    },
  );
  const html = renderReviewPage(page);

  it("makes each reviewable icon a button carrying its id, and each word its key", () => {
    expect(html).toContain(
      '<section class="word" data-key="lock" data-word="lock" data-ships="lucide:lock">',
    );
    expect(html).toContain('<span class="tag">plural: tools</span>');
    expect(html).toContain('<button type="button" class="cand stroke" data-id="lucide:lock"');
    expect(html).toContain(
      'data-key="steering wheel" data-word="steering wheel" data-beats="wheel"',
    );
    expect(html).toContain('class="reject-word"');
  });

  it("shows dropped words without buttons, with the reason", () => {
    const dropped = html.slice(html.indexOf('<details class="dropped">'));
    expect(dropped).toContain("search");
    expect(dropped).toContain("category System");
    expect(dropped).not.toContain('class="cand stroke" data-id');
  });

  it("embeds the deny list and escapes text", () => {
    expect(html).toContain('"deny":{"version":1,"words":["lock"],"icons":[]}');
    expect(html).toContain("Sets: &lt;b&gt;");
  });

  it("keeps embedded JSON from closing its script element", () => {
    expect(json({ word: "</script><script>alert(1)</script>" })).not.toContain("</script>");
    expect(JSON.parse(json({ a: "</script>" }))).toEqual({ a: "</script>" });
  });
});

describe("the page's merge rules (REVIEW_LOGIC)", () => {
  type List = { words: string[]; icons: string[] };
  // The same code the page runs, taken from the string it embeds.
  const { mergeChanges, restoreDraft } = new Function(
    `${REVIEW_LOGIC}; return { mergeChanges, restoreDraft };`,
  )() as {
    mergeChanges(current: List, base: List, state: List): List;
    restoreDraft(text: string, current: List): List;
  };
  const list = (icons: string[], words: string[] = []): List => ({ words, icons });
  const reviewed = list(["lucide:cast", "tabler:lane"], ["new", "ring"]);

  it("the page embeds them", () => {
    const page = buildReview(results, sets, emptyDenyList(), {
      generatedAt: new Date(0),
      notes: [],
    });
    expect(renderReviewPage(page)).toContain(REVIEW_LOGIC.trim());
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
