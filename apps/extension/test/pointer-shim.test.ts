// T4.3: the main-world pointer-capture shim (docs/specs/02-skribbl-integration.md §4).
import { afterEach, describe, expect, it, vi } from "vitest";
import spec05 from "../../../docs/specs/05-extension-ui.md?raw";
import entrypoint from "../src/entrypoints/pointer-shim.content";
import {
  installPointerCaptureShim,
  RESERVED_POINTER_IDS_FROM,
  SYNTHETIC_POINTER_ID,
} from "../src/skribbl/pointer-shim";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

/** A stand-in prototype whose methods throw like a browser's for any id but the mouse's (1). */
function fakeProto() {
  const calls: { method: string; self: unknown; pointerId: number }[] = [];
  const browserMethod = (method: string) =>
    function (this: unknown, pointerId: number) {
      calls.push({ method, self: this, pointerId });
      if (pointerId !== 1) throw new DOMException("No active pointer", "NotFoundError");
    };
  const proto = {
    setPointerCapture: browserMethod("set"),
    releasePointerCapture: browserMethod("release"),
  };
  return { proto: proto as unknown as Element, calls };
}

describe("installPointerCaptureShim", () => {
  it("passes ids below 9000 to the browser unchanged, errors included", () => {
    const { proto, calls } = fakeProto();
    installPointerCaptureShim(proto);
    const element = Object.create(proto) as Element;
    expect(() => element.setPointerCapture(1)).not.toThrow();
    expect(() => element.setPointerCapture(8999)).toThrow(
      expect.objectContaining({ name: "NotFoundError" }),
    );
    expect(() => element.releasePointerCapture(42)).toThrow(
      expect.objectContaining({ name: "NotFoundError" }),
    );
    expect(calls).toEqual([
      { method: "set", self: element, pointerId: 1 },
      { method: "set", self: element, pointerId: 8999 },
      { method: "release", self: element, pointerId: 42 },
    ]);
  });

  it("still calls the browser for our ids, but swallows its errors", () => {
    const { proto, calls } = fakeProto();
    installPointerCaptureShim(proto);
    const element = Object.create(proto) as Element;
    expect(() => element.setPointerCapture(RESERVED_POINTER_IDS_FROM)).not.toThrow();
    expect(() => element.releasePointerCapture(SYNTHETIC_POINTER_ID)).not.toThrow();
    expect(calls.map((call) => [call.method, call.pointerId])).toEqual([
      ["set", 9000],
      ["release", 9001],
    ]);
  });

  it("wraps only once: a second install changes nothing", () => {
    const { proto, calls } = fakeProto();
    expect(installPointerCaptureShim(proto)).toBe(true);
    const wrapped = proto.setPointerCapture;
    expect(installPointerCaptureShim(proto)).toBe(false);
    expect(proto.setPointerCapture).toBe(wrapped);
    proto.setPointerCapture(9001);
    expect(calls).toHaveLength(1);
  });

  it("uses Element.prototype by default", () => {
    const set = Element.prototype.setPointerCapture;
    const release = Element.prototype.releasePointerCapture;
    try {
      expect(installPointerCaptureShim()).toBe(true);
      expect(Element.prototype.setPointerCapture).not.toBe(set);
      expect(Element.prototype.releasePointerCapture).not.toBe(release);
    } finally {
      Element.prototype.setPointerCapture = set;
      Element.prototype.releasePointerCapture = release;
    }
  });
});

describe("on the fake game", () => {
  let game: FakeGame;
  afterEach(() => game.dispose()); // restores the methods the fake (and so the shim) replaced

  function stroke(pointerId: number) {
    const rect = game.canvas.getBoundingClientRect();
    const at = (x: number, y: number) => ({
      clientX: rect.left + ((x + 0.5) / game.canvas.width) * rect.width,
      clientY: rect.top + ((y + 0.5) / game.canvas.height) * rect.height,
    });
    const send = (type: string, x: number, y: number) =>
      game.canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          pointerType: "mouse",
          isPrimary: true,
          button: type === "pointermove" ? -1 : 0,
          buttons: type === "pointerup" ? 0 : 1,
          bubbles: true,
          ...at(x, y),
        }),
      );
    send("pointerdown", 10, 10);
    send("pointermove", 50, 50);
    send("pointerup", 50, 50);
  }

  it("makes our synthetic pointer draw, and only ours", () => {
    let t = 0;
    game = createFakeGame({ now: () => t });
    game.startMyTurn("cat", 80);
    stroke(SYNTHETIC_POINTER_ID);
    expect(game.getSegments()).toEqual([]); // without the shim the game's handler throws
    expect(game.getErrors()).toHaveLength(1);

    installPointerCaptureShim();
    t = 100;
    stroke(SYNTHETIC_POINTER_ID);
    expect(game.getSegments().map((s) => [s.from, s.to])).toEqual([
      [
        { x: 10, y: 10 },
        { x: 10, y: 10 },
      ],
      [
        { x: 10, y: 10 },
        { x: 50, y: 50 },
      ],
    ]);
    expect(game.activePointer()).toBeNull();
    expect(game.getErrors()).toHaveLength(1);

    stroke(42); // a synthetic id below our range still fails, as without the shim
    expect(game.getSegments()).toHaveLength(2);
    expect(game.getErrors()).toHaveLength(2);

    t = 200;
    game.userPointerDown(100, 100); // real input is untouched
    game.userPointerUp();
    expect(game.getSegments()).toHaveLength(3);
    expect(game.getErrors()).toHaveLength(2);
  });
});

describe("pointer-shim.content.ts", () => {
  it("runs in the MAIN world at document_start on skribbl.io (spec 01, spec 05 §1)", () => {
    expect(entrypoint).toMatchObject({
      matches: ["https://skribbl.io/*"],
      world: "MAIN",
      runAt: "document_start",
    });
    expect(spec05).toContain(
      '`pointer-shim.content.ts`: same matches, `world: "MAIN"`, `runAt: "document_start"`.',
    );
    expect(spec05).toContain('`matches: ["https://skribbl.io/*"]`');
  });

  it("main() installs the shim", () => {
    const set = Element.prototype.setPointerCapture;
    const release = Element.prototype.releasePointerCapture;
    const spy = vi.fn();
    Element.prototype.setPointerCapture = spy;
    try {
      if (!("world" in entrypoint) || entrypoint.world !== "MAIN") throw new Error("not MAIN");
      void entrypoint.main();
      expect(Element.prototype.setPointerCapture).not.toBe(spy);
      document.body.setPointerCapture(9001);
      expect(spy).toHaveBeenCalledWith(9001);
    } finally {
      Element.prototype.setPointerCapture = set;
      Element.prototype.releasePointerCapture = release;
    }
  });
});
