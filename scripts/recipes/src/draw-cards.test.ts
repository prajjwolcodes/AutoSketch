// The colour review's cards from several processors are the same as from one.
import { availableParallelism } from "node:os";
import { describe, expect, it } from "vitest";
import { drawCard, groupsOf, proposedRules } from "./colour-cards";
import { drawCards } from "./draw-cards";
import { loadLibrary } from "./library";
import { readParts } from "./read";
import { readTables } from "./tables";
import { thumbnail } from "./thumbnail";
import { workersFor } from "./workers";

describe("workersFor", () => {
  it("leaves half of the processors free, and starts few for a few cards", () => {
    expect(workersFor(1)).toBe(1);
    expect(workersFor(10_000)).toBeLessThanOrEqual(Math.max(1, availableParallelism() / 2));
    expect(workersFor(10_000)).toBeLessThanOrEqual(16);
    expect(workersFor(4)).toBeLessThanOrEqual(2);
  });
});

it(
  "drawCards gives the groups' cards in their order, as drawn here",
  { timeout: 60_000 },
  async () => {
    const library = loadLibrary();
    const tables = readTables(library);
    const rules = proposedRules(tables, library);
    // Words with icons, which are quick: three to choose from instead of thirty doodles.
    const groups = groupsOf(tables, library, rules).filter(({ words }) =>
      ["nut", "blood", "robot"].some((word) => words.includes(word)),
    );
    expect(groups).toHaveLength(3);
    const done: number[] = [];
    const cards = await drawCards(groups, tables, (count) => done.push(count));
    const parts = readParts(library);
    const here = groups.map((group) =>
      drawCard(group, rules, library, parts, (canvas) => thumbnail(canvas).toString("base64")),
    );
    expect(cards).toEqual(here);
    expect(done).toEqual([1, 2, 3]);
  },
);
