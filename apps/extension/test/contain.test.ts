// T6.1: the containment helper every browser-called callback goes through.
import { describe, expect, it, vi } from "vitest";
import { contain, describeError } from "../src/contain";

describe("contain", () => {
  it("calls the function with its arguments", () => {
    const fn = vi.fn();
    const onError = vi.fn();
    contain(fn, onError)(1, "two");
    expect(fn).toHaveBeenCalledWith(1, "two");
    expect(onError).not.toHaveBeenCalled();
  });

  it("hands what it throws to onError and returns normally", () => {
    const error = new Error("boom");
    const onError = vi.fn();
    const wrapped = contain(() => {
      throw error;
    }, onError);
    expect(() => wrapped()).not.toThrow();
    expect(onError).toHaveBeenCalledWith(error);
  });

  it("drops an error thrown by onError itself", () => {
    const wrapped = contain(
      () => {
        throw new Error("first");
      },
      () => {
        throw new Error("second");
      },
    );
    expect(() => wrapped()).not.toThrow();
  });
});

describe("describeError", () => {
  it("gives an Error's message, or the value as text", () => {
    expect(describeError(new TypeError("bad"))).toBe("bad");
    expect(describeError("plain")).toBe("plain");
    expect(describeError(42)).toBe("42");
  });
});
