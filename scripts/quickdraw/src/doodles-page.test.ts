// The doodle review's page: what it shows, that it asks nobody for anything, and that what a click rejects
// is what the pipeline leaves out.
import { parseList } from "@autosketch/icons/review-list";
import type { CategoryData } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { readCategories } from "./categories";
import { makeDoodlesPage } from "./doodle-review";
import { CLIENT, doodlesPage, type DoodlesPage } from "./doodles-page";
import { PRONE } from "./prone";
import { REJECTS, REJECTS_FILE, readRejects, withoutRejects } from "./rejects";

const doodle = (id: string): CategoryData["drawings"][number] => ({
  id,
  strokes: [
    [
      [0, 10, 20],
      [5, 15, 25],
    ],
    [[7], [9]],
  ],
});
const pageOf = (change: Partial<DoodlesPage> = {}) =>
  doodlesPage({
    sections: [
      { category: "bat", why: "Why bats.", doubtful: ["2", "9"], drawings: ["1", "2"].map(doodle) },
      { category: "cat", why: "Why cats.", drawings: [doodle("3")] },
    ],
    allCategories: 345,
    rejects: new Set(["bat/1", "castle/12"]),
    generatedAt: new Date(0),
    ...change,
  });

/** Runs the page's script with as much of a browser as it needs. */
async function opened(html: string) {
  type Handler = (event?: unknown) => void;
  const element = (more: object = {}) => {
    const on: Record<string, Handler> = {};
    const attributes: Record<string, string> = {};
    return {
      hidden: false,
      value: "",
      textContent: "",
      ...more,
      attributes,
      on,
      addEventListener: (name: string, handler: Handler) => void (on[name] = handler),
      setAttribute: (name: string, value: string) => void (attributes[name] = value),
    };
  };
  const sections = html
    .split('<section data-category="')
    .slice(1)
    .map((part) => {
      const doodles = [...part.matchAll(/class="doodle( doubtful)?"[^>]*data-key="([^"]*)"/g)].map(
        ([, doubtful, key]) =>
          element({ dataset: { key }, classList: { contains: () => doubtful !== undefined } }),
      );
      const dataset = { category: part.slice(0, part.indexOf('"')) };
      return element({ dataset, doodles, querySelectorAll: () => doodles }) as ReturnType<
        typeof element
      > & { doodles: typeof doodles };
    });
  const doodles = sections.flatMap((section) => section.doodles);
  const [, state = ""] = /id="review-state">([^]*?)<\/script>/.exec(html) ?? [];
  const byId = new Map<string, ReturnType<typeof element>>();
  const get = (id: string) => {
    if (!byId.has(id)) byId.set(id, element({ textContent: id === "review-state" ? state : "" }));
    return byId.get(id)!;
  };
  const document = {
    ...element(),
    getElementById: get,
    querySelectorAll: (what: string) => (what === "section" ? sections : doodles),
  };
  const drafts = new Map<string, string>();
  const storage = {
    getItem: (key: string) => drafts.get(key) ?? null,
    setItem: (key: string, value: string) => void drafts.set(key, value),
    removeItem: (key: string) => void drafts.delete(key),
  };
  const [, script = ""] = /<script>([^]*)<\/script>/.exec(html) ?? [];
  new Function("document", "window", "location", "localStorage", script)(
    document,
    element(),
    { protocol: "file:" },
    storage,
  );
  await Promise.resolve();
  const at = (key: string) => doodles[keysOf(html).indexOf(key)]!;
  return {
    counts: () => get("counts").textContent,
    draft: () => drafts.get(CLIENT.draft),
    click: (key: string | null) =>
      document.on.click!({ target: { closest: () => (key === null ? null : at(key)) } }),
    choose(id: "category" | "show", value: string) {
      get(id).value = value;
      get(id).on.input!();
    },
    pressed: () => keysOf(html).filter((key) => at(key!).attributes["aria-pressed"] === "true"),
    visible: () => keysOf(html).filter((key) => !at(key!).hidden),
    sections: () => sections.filter(({ hidden }) => !hidden).length,
  };
}
const keysOf = (html: string) => [...html.matchAll(/data-key="([^"]*)"/g)].map(([, key]) => key);

describe("the doodle review's page", () => {
  it("shows every doodle of the categories, and says why they are there", () => {
    const html = pageOf();
    expect(keysOf(html)).toEqual(["bat/1", "bat/2", "cat/3"]);
    expect(html).toContain("3 doodles: all that we ship of the 2 categories (of 345)");
    expect(html).toMatch(/<h2>bat<\/h2>\s*<p class="meta">Why bats\.<\/p>/);
    expect(html).toContain('<polyline points="0,5 10,15 20,25"/>');
    // A dot.
    expect(html).toContain('<polyline points="7,9 7,9"/>');
  });

  it("marks those that looked doubtful, if they are still there", () => {
    const html = pageOf();
    expect(html).toContain("looked doubtful (1)");
    expect(html.match(/class="doodle doubtful"[^>]*data-key="bat\/2"/g)).toHaveLength(1);
    expect(html.match(/class="doodle doubtful"/g)).toHaveLength(1);
  });

  it("has the whole list, and names what is on it and not in the data any more", () => {
    const html = pageOf();
    expect(html).toContain('{"list":{"version":1,"doodles":["bat/1","castle/12"]}}');
    expect(html).toContain("no longer in the data, so not shown: castle/12.");
    expect(pageOf({ rejects: new Set(["bat/1"]) })).not.toContain("no longer in the data");
    const many = new Set(Array.from({ length: 13 }, (_, i) => `castle/${i}`));
    expect(pageOf({ rejects: many })).toContain("no longer in the data: 13 doodles.");
  });

  it("asks nobody for anything: no address, no file", () => {
    expect(pageOf()).not.toMatch(/https?:\/\/|<link|<img|@import|url\(/);
  });

  it("escapes what it shows", () => {
    const html = pageOf({
      sections: [{ category: '<b>"x"', why: "<i>", drawings: [doodle('"><u>')] }],
      rejects: new Set(["</script><b>/1"]),
    });
    expect(html).not.toMatch(/<b>"x"|<i>|<u>|<\/script><b>/);
  });

  it("has a script that parses, and keeps its own draft and file", () => {
    const [, script = ""] = /<script>([^]*)<\/script>/.exec(pageOf()) ?? [];
    expect(() => new Function(script)).not.toThrow();
    expect(script).toContain(JSON.stringify(CLIENT.draft));
    expect(CLIENT.draft).toBe("autosketch-doodle-review-draft");
    expect(REJECTS_FILE.pathname.endsWith(`/${CLIENT.folder}/${CLIENT.file}`)).toBe(true);
    expect(CLIENT.keys).toEqual(REJECTS.keys);
  });

  it("rejects a doodle with a click, and takes it back with another", async () => {
    const page = await opened(pageOf());
    expect(page.pressed()).toEqual(["bat/1"]);
    expect(page.counts()).toBe("1 rejected on this page, 1 elsewhere or before.");
    page.click("cat/3");
    expect(page.pressed()).toEqual(["bat/1", "cat/3"]);
    expect(page.counts()).toBe(
      "2 rejected on this page, 1 elsewhere or before (not exported yet).",
    );
    expect(JSON.parse(page.draft()!)).toHaveProperty("state.doodles", [
      "bat/1",
      "castle/12",
      "cat/3",
    ]);
    page.click(null);
    page.click("cat/3");
    expect(page.pressed()).toEqual(["bat/1"]);
    expect(page.draft()).toBeUndefined();
  });

  it("can show one category, the doubtful ones and the rejected ones", async () => {
    const page = await opened(pageOf());
    expect(page.visible()).toEqual(["bat/1", "bat/2", "cat/3"]);
    page.choose("category", "cat");
    expect([page.visible(), page.sections()]).toEqual([["cat/3"], 1]);
    page.choose("show", "doubtful");
    expect([page.visible(), page.sections()]).toEqual([[], 0]);
    page.choose("category", "");
    expect(page.visible()).toEqual(["bat/2"]);
    page.choose("show", "rejected");
    expect(page.visible()).toEqual(["bat/1"]);
    page.choose("show", "");
    expect([page.visible(), page.sections()]).toEqual([["bat/1", "bat/2", "cat/3"], 2]);
  });

  it("gives each doodle the key that the pipeline goes by", () => {
    const [first = ""] = keysOf(pageOf());
    const rejects = new Set(parseList(REJECTS, { version: 1, doodles: [first] }).doodles);
    expect(withoutRejects("bat", [{ id: "1" }, { id: "2" }], rejects)).toEqual([{ id: "2" }]);
  });
});

describe("the page as committed", () => {
  it("has all shipped doodles of the prone categories, without the rejected ones", async () => {
    const [html, rejects, all] = await Promise.all([
      makeDoodlesPage(),
      readRejects(),
      readCategories(),
    ]);
    const names = PRONE.map(({ category }) => category);
    expect(new Set(names).size).toBe(names.length);
    expect(all).toEqual(expect.arrayContaining(names));
    const keys = keysOf(html);
    const here = [...rejects].filter((key) => names.includes(key.split("/")[0]!));
    expect(keys).toHaveLength(names.length * 30 - here.length);
    expect(keys.filter((key) => rejects.has(key!))).toEqual([]);
    // Every mark is on a doodle that is there, or that was rejected since.
    for (const { category, doubtful = [] } of PRONE) {
      for (const id of doubtful) expect([...keys, ...rejects]).toContain(`${category}/${id}`);
    }
  });

  it("can show other categories", async () => {
    const html = await makeDoodlesPage("face,castle");
    expect(
      [...html.matchAll(/<section data-category="([^"]*)">/g)].map(([, name]) => name),
    ).toEqual(["face", "castle"]);
    await expect(makeDoodlesPage("dragonfly")).rejects.toThrow("dragonfly");
  });
});
