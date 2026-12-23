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
  source: "quickdraw",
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

/** Spec 08 §5's icon example. */
const iconMatched = {
  matched: true,
  word: "lock",
  category: "icons:lock",
  via: "icon",
  source: "icons",
  drawing: { id: "lucide:lock", strokes: matched.drawing.strokes, width: 256, height: 256 },
  attribution: "Lucide by Lucide Contributors, ISC",
  set: {
    prefix: "lucide",
    name: "Lucide",
    author: "Lucide Contributors",
    licence: "ISC",
    licenceUrl: "https://github.com/lucide-icons/lucide/blob/main/LICENSE",
  },
} satisfies DrawingResponse;

const asResponse = (body: DrawingResponse) => body;

describe("DrawingResponse contract (spec 04 §4)", () => {
  it("accepts the documented examples", () => {
    expectTypeOf(matched).toExtend<DrawingResponse>();
    expectTypeOf(iconMatched).toExtend<DrawingResponse>();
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
    // @ts-expect-error every match says its source (v1.1)
    asResponse({ ...matched, source: undefined });
    // @ts-expect-error an icon match carries its set
    asResponse({ ...iconMatched, set: undefined });
    // @ts-expect-error an icon match's category is icons:<key>
    asResponse({ ...iconMatched, category: "lock" });
    // @ts-expect-error an icon match's via is "icon"
    asResponse({ ...iconMatched, via: "exact" });
    // @ts-expect-error a Quick, Draw! match has no icon via
    asResponse({ ...matched, via: "icon" });
  });
});

const allMatched = {
  matched: true,
  word: "cat",
  category: "cat",
  via: "exact",
  source: "quickdraw",
  drawings: [matched.drawing],
  attribution: "Quick, Draw! by Google Creative Lab, CC BY 4.0",
} satisfies AllDrawingsResponse;

const { drawing: iconDrawing, ...iconFields } = iconMatched;
const allIcon = { ...iconFields, drawings: [iconDrawing] } satisfies AllDrawingsResponse;
/** Spec 04 §4's `others` example. */
const allIconOthers = {
  ...allIcon,
  others: [
    {
      drawing: { ...iconDrawing, id: "ph:lock" },
      attribution: "Phosphor by Phosphor Icons, MIT",
      set: {
        prefix: "ph",
        name: "Phosphor",
        author: "Phosphor Icons",
        licence: "MIT",
        licenceUrl: "https://github.com/phosphor-icons/core/blob/main/LICENSE",
      },
    },
  ],
} satisfies AllDrawingsResponse;

const asAll = (body: AllDrawingsResponse) => body;

describe("AllDrawingsResponse contract (spec 04 §4, all=1)", () => {
  it("accepts the documented example and the same no-match bodies", () => {
    expectTypeOf(allMatched).toExtend<AllDrawingsResponse>();
    expectTypeOf(allIcon).toExtend<AllDrawingsResponse>();
    expectTypeOf(allIconOthers).toExtend<AllDrawingsResponse>();
    expectTypeOf(noCategory).toExtend<AllDrawingsResponse>();
    expectTypeOf(unsupportedLanguage).toExtend<AllDrawingsResponse>();
  });

  it("rejects one drawing in place of the list", () => {
    // @ts-expect-error all=1 returns `drawings`, not `drawing`
    asAll({ ...matched });
  });

  it("rejects a further drawing without its credit", () => {
    const [{ drawing }] = allIconOthers.others as [(typeof allIconOthers.others)[number]];
    // @ts-expect-error every further drawing carries its own attribution and set
    asAll({ ...allIcon, others: [{ drawing }] });
  });
});
