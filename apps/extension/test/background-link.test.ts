// T6.1: the content script's messages to the background, including after the extension was
// reloaded or updated under the page (an orphaned content script).
import type { ExtensionMessage, Status } from "@autosketch/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { createBackgroundLink, ORPHANED_ERROR } from "../src/content/background-link";

const idle: Status = { kind: "idle" };

/** `send` is wrapped in a plain function, not vi.fn: a spy would handle its own rejections. */
function setup(send: (message: ExtensionMessage) => Promise<unknown>) {
  const ctx = { isInvalid: false };
  const calls: ExtensionMessage[][] = [];
  const sent = (message: ExtensionMessage) => {
    calls.push([message]);
    return send(message);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the fake answers every message type
  const link = createBackgroundLink(ctx, sent as any);
  return { ctx, sent: { mock: { calls } }, link };
}

describe("createBackgroundLink", () => {
  it("passes GET_DRAWING, RESOLVE_WORDS and STATUS on to the background", async () => {
    const reply = { matched: false, word: "x", reason: "no-category" } as const;
    const { sent, link } = setup(async () => reply);
    expect(await link.getDrawing("x")).toEqual(reply);
    expect(await link.resolveWords(["x", "y"])).toEqual(reply);
    link.reportStatus(idle);
    expect(sent.mock.calls).toEqual([
      [{ type: "GET_DRAWING", word: "x" }],
      [{ type: "RESOLVE_WORDS", words: ["x", "y"] }],
      [{ type: "STATUS", status: idle }],
    ]);
  });

  it("asks for another drawing with another: true (T9.2)", async () => {
    const { sent, link } = setup(async () => ({ error: "x" }));
    await link.getDrawing("cat", { another: true });
    const scene = { width: 800, height: 600, brush: 10 } as const;
    await link.getDrawing("cat", { scene });
    expect(sent.mock.calls).toEqual([
      [{ type: "GET_DRAWING", word: "cat", another: true }],
      [{ type: "GET_DRAWING", word: "cat", scene }],
    ]);
  });

  it("a STATUS that fails, by rejecting or by throwing at once, is dropped", async () => {
    const rejecting = setup(() => Promise.reject(new Error("worker restarting")));
    expect(() => rejecting.link.reportStatus(idle)).not.toThrow();
    const throwing = setup(() => {
      throw new Error("Extension context invalidated.");
    });
    expect(() => throwing.link.reportStatus(idle)).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0)); // no unhandled rejection either
  });

  it("a GET_DRAWING that throws at once becomes a rejection (an error status in the controller)", async () => {
    const { link } = setup(() => {
      throw new Error("Extension context invalidated.");
    });
    await expect(link.getDrawing("cat")).rejects.toThrow("Extension context invalidated.");
  });

  it("orphaned: sends nothing; GET_DRAWING and RESOLVE_WORDS answer with an error", async () => {
    const { ctx, sent, link } = setup(async () => undefined);
    ctx.isInvalid = true;
    link.reportStatus(idle);
    expect(await link.getDrawing("cat")).toEqual({ error: ORPHANED_ERROR });
    expect(await link.resolveWords(["cat"])).toEqual({ error: ORPHANED_ERROR });
    expect(sent.mock.calls).toEqual([]);
  });
});

describe("onDrawAnother (spec 01, T9.2)", () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());
  const { onMessage } = fakeBrowser.runtime;
  /** What the listeners return for the message. */
  const receive = (message: unknown) => onMessage.trigger(message, {}, () => {});

  it("calls the listener for DRAW_ANOTHER only, until unsubscribed", async () => {
    const { link } = setup(async () => undefined);
    const listener = vi.fn();
    const stop = link.onDrawAnother(listener);
    for (const other of [null, "DRAW_ANOTHER", {}, { type: "GET_STATUS" }]) {
      await receive(other);
    }
    expect(listener).not.toHaveBeenCalled();
    // Nothing to answer with: the background expects no reply.
    expect(await receive({ type: "DRAW_ANOTHER" })).toEqual([undefined]);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    expect(onMessage.hasListeners()).toBe(false);
  });

  it("orphaned: listens to nothing, and unsubscribing can't throw into the page", () => {
    const { ctx, link } = setup(async () => undefined);
    const stop = link.onDrawAnother(() => {});
    vi.spyOn(onMessage, "removeListener").mockImplementation(() => {
      throw new Error("Extension context invalidated.");
    });
    expect(stop).not.toThrow();
    vi.restoreAllMocks();
    fakeBrowser.reset();
    ctx.isInvalid = true;
    link.onDrawAnother(() => {})();
    expect(onMessage.hasListeners()).toBe(false);
  });
});
