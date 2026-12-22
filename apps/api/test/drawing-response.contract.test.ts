// Type-level contract test, checked by `tsc` (pnpm typecheck): the example bodies from
// docs/specs/04-backend-api.md §4 must be valid DrawingResponse values, so the shared type and the
// documented wire format can't drift apart. Route tests (T2.3) add runtime checks of real responses.
import type { AllDrawingsResponse, DrawingResponse } from "@autosketch/shared";
import { describe, expectTypeOf, it } from "vitest";

const matched = {
  matched: true,
  word: "cat",
  category: "cat",
  via: "exact",
  drawing: {
    id: "4567",
    strokes: [
      [
        [10, 120, 240],
        [30, 200, 30],
      ],
    ],
    width: 256,
    height: 256,
  },
  attribution: "Quick, Draw! by Google Creative Lab, CC BY 4.0",
} satisfies DrawingResponse;

const noCategory = {
  matched: false,
  word: "spaceship",
  reason: "no-category",
} satisfies DrawingResponse;

const unsupportedLanguage = {
  matched: false,
  reason: "unsupported-language",
} satisfies DrawingResponse;

const asResponse = (body: DrawingResponse) => body;

describe("DrawingResponse contract (spec 04 §4)", () => {
  it("accepts the documented examples", () => {
    expectTypeOf(matched).toExtend<DrawingResponse>();
    expectTypeOf(noCategory).toExtend<DrawingResponse>();
    expectTypeOf(unsupportedLanguage).toExtend<DrawingResponse>();
  });

  it("rejects bodies that break the contract", () => {
    // @ts-expect-error a matched response must include the drawing
    asResponse({ ...matched, drawing: undefined });
    // @ts-expect-error `via` must be one of the resolver rules
    asResponse({ ...matched, via: "fuzzy" });
    // @ts-expect-error a no-category response must echo the word
    asResponse({ matched: false, reason: "no-category" });
  });
});

const allMatched = {
  matched: true,
  word: "cat",
  category: "cat",
  via: "exact",
  drawings: [matched.drawing],
  attribution: "Quick, Draw! by Google Creative Lab, CC BY 4.0",
} satisfies AllDrawingsResponse;

const asAll = (body: AllDrawingsResponse) => body;

describe("AllDrawingsResponse contract (spec 04 §4, all=1)", () => {
  it("accepts the documented example and the same no-match bodies", () => {
    expectTypeOf(allMatched).toExtend<AllDrawingsResponse>();
    expectTypeOf(noCategory).toExtend<AllDrawingsResponse>();
    expectTypeOf(unsupportedLanguage).toExtend<AllDrawingsResponse>();
  });

  it("rejects one drawing in place of the list", () => {
    // @ts-expect-error all=1 returns `drawings`, not `drawing`
    asAll({ ...matched });
  });
});
