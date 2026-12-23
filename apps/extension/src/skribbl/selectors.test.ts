import type { BrushSize } from "@autosketch/shared";
import { describe, expect, expectTypeOf, it } from "vitest";
import spec from "../../../../docs/specs/02-skribbl-integration.md?raw";
import {
  ACTION_INDEX,
  BRUSH_SIZES,
  COMBINATION_JOINER,
  GAME_MOVE_THROTTLE_MS,
  LOBBY_SELECTORS,
  SELECTORS,
  TOOL_INDEX,
} from "./selectors";

/** The `| \`name\` | \`selector\` | meaning |` rows of the spec 02 section with this heading, in order. */
function specSelectorRows(heading: string): [string, string][] {
  const section = spec.split(/^## /m).find((part) => part.startsWith(heading));
  if (section === undefined) throw new Error(`spec 02 has no '## ${heading}' section`);
  return [...section.matchAll(/^\| `([^`]+)` \| `([^`]+)` \|/gm)].map(
    ([, name, selector]) => [name ?? "", selector ?? ""] as [string, string],
  );
}

describe.each([
  ["SELECTORS", SELECTORS, "1. Selectors"],
  ["LOBBY_SELECTORS", LOBBY_SELECTORS, "9. Lobby"],
] as const)("%s", (_, selectors, heading) => {
  it(`has exactly the rows of spec 02 "${heading}", same names, selectors and order`, () => {
    const rows = specSelectorRows(heading);
    expect(rows.length).toBeGreaterThan(0);
    expect(Object.entries(selectors)).toEqual(rows);
  });

  it("are all valid CSS selectors", () => {
    for (const selector of Object.values(selectors)) {
      expect(() => document.querySelector(selector)).not.toThrow();
    }
  });
});

describe("game constants", () => {
  it("BRUSH_SIZES lists the shared BrushSize values, smallest first", () => {
    expectTypeOf<(typeof BRUSH_SIZES)[number]>().toEqualTypeOf<BrushSize>();
    expect([...BRUSH_SIZES]).toEqual([...BRUSH_SIZES].sort((a, b) => a - b));
    expect(spec).toContain("Brush presets in order 4, 10, 20, 32, 40");
  });

  it("TOOL_INDEX and the throttle match spec 02", () => {
    expect(TOOL_INDEX).toEqual({ brush: 0, fill: 1 });
    expect(spec).toContain("Index 0 = Brush, 1 = Fill");
    expect(GAME_MOVE_THROTTLE_MS).toBeCloseTo(11.11, 2);
    expect(spec).toContain("less than 1000/90 ms");
  });

  it("ACTION_INDEX matches spec 02", () => {
    expect(ACTION_INDEX).toEqual({ undo: 0, clear: 1 });
    expect(spec).toContain("Index 0 = Undo, 1 = Clear");
  });

  it("COMBINATION_JOINER matches spec 02", () => {
    expect(COMBINATION_JOINER).toBe("+");
    expect(spec).toContain("two chosen words joined by `+`, no spaces around it");
  });
});
