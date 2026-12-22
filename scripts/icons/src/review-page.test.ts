import { describe, expect, it } from "vitest";
import { analyzeWords, type LoadedSet } from "./coverage";
import { emptyDenyList } from "./deny";
import { makeFilter } from "./filter";
import { json, renderReviewPage } from "./preview";
import { buildReview } from "./review-data";
import { buildCleanIndex, type IconSet } from "./sets";
import type { UpstreamMeta } from "./upstream";

const square = '<path fill="none" stroke="#000" d="M2 2h20v20H2z"/>';
function fakeSet(prefix: string, names: string[]): LoadedSet {
  const set: IconSet = {
    info: { name: `Set ${prefix}`, author: { name: "A" }, license: { title: "MIT", spdx: "MIT" } },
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
  fakeSet("tabler", ["lock", "search", "wheel-chair", "steering-wheel"]),
  fakeSet("lucide", ["lock"]),
];
const filter = makeFilter(
  { tabler: meta({ lock: ["System"], search: ["System"] }), lucide: meta({ lock: ["security"] }) },
  {},
);
const results = analyzeWords(
  ["lock", "search", "steering wheel", "wheel", "cat", "nothing"],
  ["wheel", "cat"],
  { aliases: {}, deny: [] },
  sets,
  { filter, deny: emptyDenyList() },
);

describe("buildReview", () => {
  const page = buildReview(results, sets, emptyDenyList(), {
    generatedAt: new Date(0),
    notes: ["n"],
  });

  it("lists words icons would draw, with the filter's drops beside them", () => {
    expect(page.words.map((w) => w.word)).toEqual(["lock", "steering wheel"]);
    const lock = page.words[0]!;
    expect(lock.candidates.map((c) => c.id)).toEqual(["lucide:lock"]);
    expect(lock.excluded).toMatchObject([
      { candidate: { id: "tabler:lock" }, reason: "category System" },
    ]);
    expect(page.words[1]).toMatchObject({ key: "steering wheel", beats: "wheel" });
  });

  it("keeps words the filter emptied apart, view only", () => {
    expect(page.dropped.map((w) => w.word)).toEqual(["search"]);
  });

  it("counts what stays drawable without the page: Quick, Draw! words not on it", () => {
    // wheel and cat (rule 1); steering wheel is on the page (it would fall back to rule 5).
    expect(page.coverage).toEqual({ listSize: 6, drawableElsewhere: 2 });
  });

  it("counts the categories dropped per set", () => {
    const tabler = page.categoryTable.find((t) => t.prefix === "tabler")!;
    expect(tabler.categories.find((c) => c.name === "System")).toEqual({
      name: "System",
      count: 2,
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
    expect(html).toContain('<section class="word" data-key="lock" data-word="lock">');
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
