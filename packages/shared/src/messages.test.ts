// Type-level tests: `tsc` (pnpm typecheck) checks these; at runtime they are no-ops.
import { describe, expectTypeOf, it } from "vitest";
import type { DrawingResponse, MessageResponse, Settings, Status, Stroke } from "./index";

describe("MessageResponse", () => {
  it("maps each message to its reply from spec 01", () => {
    expectTypeOf<MessageResponse<{ type: "GET_DRAWING"; word: string }>>().toEqualTypeOf<
      DrawingResponse | { error: string }
    >();
    expectTypeOf<MessageResponse<{ type: "GET_STATUS" }>>().toEqualTypeOf<Status>();
    expectTypeOf<MessageResponse<{ type: "STATUS"; status: Status }>>().toEqualTypeOf<void>();
  });

  it("answers RESOLVE_WORDS with one result per word or an error (spec 07 §5)", () => {
    expectTypeOf<MessageResponse<{ type: "RESOLVE_WORDS"; words: string[] }>>().toEqualTypeOf<
      | { results: { word: string; drawable: boolean; source: "quickdraw" | "icons" | null }[] }
      | { error: string }
    >();
  });
});

describe("Settings", () => {
  it("accepts only skribbl.io brush presets or auto", () => {
    expectTypeOf<10>().toExtend<Settings["brush"]>();
    expectTypeOf<"auto">().toExtend<Settings["brush"]>();
    expectTypeOf<5>().not.toExtend<Settings["brush"]>();
  });
});

describe("DrawingResponse", () => {
  it("narrows on `matched`", () => {
    const handle = (r: DrawingResponse) => (r.matched ? r.drawing.strokes : r.reason);
    expectTypeOf(handle).returns.toEqualTypeOf<Stroke[] | "no-category" | "unsupported-language">();
  });
});
