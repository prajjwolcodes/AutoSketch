import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changeSince, formatAnswers, parseAnswers, readAnswers } from "./answers";
import type { WordResult } from "./coverage";

const file = (words: Record<string, unknown>, extra: object = {}) => ({
  version: 1,
  release: "v1.1",
  words,
  ...extra,
});

describe("changeSince", () => {
  const answers = parseAnswers(file({ cat: "quickdraw:cat", "polar bear": "quickdraw:bear" }));

  it("tells a new word, another first picture, the same one, and a lost one apart", () => {
    expect(changeSince(answers, "robot", "tabler:robot")).toBe("new");
    expect(changeSince(answers, "Polar Bear", "game-icons:polar-bear")).toBe("changed");
    expect(changeSince(answers, "Cat", "quickdraw:cat")).toBe("same");
    expect(changeSince(answers, "cat", null)).toBe("lost");
    expect(changeSince(answers, "xyzzy", null)).toBeNull();
  });
});

describe("parseAnswers", () => {
  it("takes normalized words and what drew them", () => {
    const { release, words } = parseAnswers(
      file({ cat: "quickdraw:cat", "ice cream": "quickdraw:ice cream", lock: "lucide:lock" }),
    );
    expect(release).toBe("v1.1");
    expect(words.get("ice cream")).toBe("quickdraw:ice cream");
    expect(words.size).toBe(3);
  });

  it("refuses anything else", () => {
    expect(() => parseAnswers(file({}, { version: 2 }))).toThrow(/version 1/);
    expect(() => parseAnswers(file({}, { release: "" }))).toThrow(/release name/);
    expect(() => parseAnswers(file({}, { words: [] }))).toThrow(/words must be an object/);
    expect(() => parseAnswers(null)).toThrow(/version 1/);
    expect(() => parseAnswers(file({ Cat: "quickdraw:cat" }))).toThrow(/bad entry "Cat"/);
    expect(() => parseAnswers(file({ lock: "lock" }))).toThrow(/bad entry "lock"/);
    expect(() => parseAnswers(file({ lock: 7 }))).toThrow(/bad entry "lock"/);
  });

  it("a missing file stops the run: everything would look new", async () => {
    const dir = await mkdtemp(join(tmpdir(), "icons-answers-"));
    try {
      await expect(readAnswers(join(dir, "answers.json"))).rejects.toThrow(/ENOENT/);
      await writeFile(join(dir, "answers.json"), JSON.stringify(file({ cat: "quickdraw:cat" })));
      expect((await readAnswers(join(dir, "answers.json"))).words.size).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("formatAnswers", () => {
  const result = (word: string, drawnBy: Pick<WordResult, "match" | "served">): WordResult => ({
    word,
    quickdraw: null,
    options: [],
    wordDenied: false,
    ...drawnBy,
  });
  const served = { set: "tabler", icon: "robot", key: "robot", via: "exact" } as const;
  const results = [
    result("Robot", {
      match: { source: "icons", key: "robot", keys: ["robot"], via: "icon" },
      served,
    }),
    result("Cat", {
      match: { source: "quickdraw", category: "cat", via: "exact" },
      served: null,
    }),
    result("xyzzy", { match: null, served: null }),
  ];

  it("writes the drawn words only, sorted, in the form parseAnswers reads", () => {
    const text = formatAnswers("v1.2", results);
    expect(text).toBe(
      '{\n  "version": 1,\n  "release": "v1.2",\n  "words": {\n    "cat": "quickdraw:cat",\n    "robot": "tabler:robot"\n  }\n}\n',
    );
    expect([...parseAnswers(JSON.parse(text)).words]).toEqual([
      ["cat", "quickdraw:cat"],
      ["robot", "tabler:robot"],
    ]);
  });
});

describe("data/answers.json", () => {
  it("is valid", async () => {
    const { release, words } = await readAnswers();
    expect(release).toMatch(/^v\d+\.\d+$/);
    expect(words.size).toBeGreaterThan(700);
  });
});
