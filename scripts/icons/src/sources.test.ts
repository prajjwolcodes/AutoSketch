import { describe, expect, it } from "vitest";
import type { IconCandidate, LoadedSet, WordResult } from "./coverage";
import type { IconifyInfo } from "./sets";
import { sourceRows } from "./sources";

type Set = Pick<LoadedSet, "config" | "set">;
const set = (prefix: string, title: string, spdx?: string): Set => {
  const license = { title, ...(spdx === undefined ? {} : { spdx }) };
  const info: IconifyInfo = { name: `Set ${prefix}`, author: { name: "A" }, license };
  const json = { prefix, icons: {} };
  return { config: { prefix, styles: [""] }, set: { info, metadata: {}, json } };
};
const option = (from: string, more: Partial<IconCandidate> = {}): IconCandidate => ({
  set: from,
  name: "robot",
  icon: "robot",
  via: "exact",
  viaAlias: false,
  drawable: true,
  denied: false,
  ...more,
});
/** A word drawn by the first of these options, or by Quick, Draw! when there is none. */
const result = (...options: IconCandidate[]): WordResult => {
  const first = options[0];
  return {
    word: "robot",
    quickdraw: first === undefined ? { category: "cat", via: "alias" } : null,
    match:
      first === undefined
        ? { source: "quickdraw", category: "cat", via: "alias" }
        : { source: "icons", key: first.name, keys: [first.name], via: "icon" },
    served: first === undefined ? null : { set: first.set, icon: "x", key: "x", via: first.via },
    options,
    wordDenied: false,
  };
};

describe("sourceRows", () => {
  const sets = [set("first", "MIT", "MIT"), set("second", "CC BY 3.0", "CC-BY-3.0")];

  it("counts each set's words, those it borrows by alias, and those nothing else draws", () => {
    const rows = sourceRows(
      [
        result(option("first"), option("second")), // second would take over
        result(option("first")),
        result(option("first"), option("second", { denied: true })), // rejected: it can't
        result(option("first", { via: "alias" })),
        { ...result(option("first")), quickdraw: { category: "cat", via: "partial" } }, // rule 5
        result(option("second", { via: "plural" })),
        result(), // Quick, Draw!
      ],
      sets,
    );
    expect(rows).toEqual([
      {
        prefix: "first",
        name: "Set first",
        licence: "MIT",
        spdx: "MIT",
        flagged: false,
        words: 5,
        borrowed: 1,
        only: 3,
      },
      {
        prefix: "second",
        name: "Set second",
        licence: "CC BY 3.0",
        spdx: "CC-BY-3.0",
        flagged: false,
        words: 1,
        borrowed: 0,
        only: 1,
      },
    ]);
  });

  it("flags any licence but MIT, ISC, Apache-2.0 and CC BY", () => {
    const flagged = (spdx?: string) => sourceRows([], [set("a", "Title", spdx)])[0]!.flagged;
    for (const good of ["MIT", "ISC", "Apache-2.0", "CC-BY-3.0", "CC-BY-4.0"]) {
      expect(flagged(good), good).toBe(false);
    }
    const others = [
      "CC-BY-SA-4.0",
      "CC-BY-NC-4.0",
      "CC-BY-ND-4.0",
      "CC0-1.0",
      "GPL-3.0",
      "OFL-1.1",
    ];
    for (const other of [...others, "MIT-0", undefined]) expect(flagged(other), other).toBe(true);
  });
});
