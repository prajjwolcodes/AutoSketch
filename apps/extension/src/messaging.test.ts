import type { GetDrawingReply, Status } from "@autosketch/shared";
import { beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { sendMessage } from "./messaging";

describe("sendMessage", () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it("delivers the message and returns the reply typed for it", async () => {
    const received: unknown[] = [];
    fakeBrowser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      received.push(message);
      sendResponse({ kind: "idle" } satisfies Status);
      return true;
    });

    const reply = await sendMessage({ type: "GET_STATUS" });

    expectTypeOf(reply).toEqualTypeOf<Status>();
    expect(received).toEqual([{ type: "GET_STATUS" }]);
    expect(reply).toEqual({ kind: "idle" });
  });

  it("types GET_DRAWING replies as the API's answer or an error", () => {
    expectTypeOf(
      sendMessage<{ type: "GET_DRAWING"; word: string }>,
    ).returns.resolves.toEqualTypeOf<GetDrawingReply>();
  });
});
