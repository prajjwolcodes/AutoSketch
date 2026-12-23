// T3.5: the self-check on the fake skribbl.io page (docs/specs/02-skribbl-integration.md §8).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import spec02 from "../../../docs/specs/02-skribbl-integration.md?raw";
import spec05 from "../../../docs/specs/05-extension-ui.md?raw";
import { SELECTORS, type SelectorName } from "../src/skribbl/selectors";
import {
  createSelfCheck,
  findMissing,
  REQUIRED_IN_ROOM,
  SELF_CHECK_GRACE_MS,
  SELF_CHECK_INTERVAL_MS,
  SKRIBBL_CHANGED_STATUS,
  type RequiredElement,
  type SelfCheck,
} from "../src/skribbl/self-check";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

let game: FakeGame;
let check: SelfCheck;
let events: (["broken", RequiredElement[]] | ["recovered"])[];

/** Creates the self-check now, which is when it takes the page to have loaded. */
function createCheck(): SelfCheck {
  return createSelfCheck({
    onBroken: (missing) => events.push(["broken", missing]),
    onRecovered: () => events.push(["recovered"]),
    now: () => Date.now(), // faked by vi.useFakeTimers
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  events = [];
  game = createFakeGame(); // in a room
  check = createCheck();
});

afterEach(() => {
  check.stop();
  game.dispose();
  vi.useRealTimers();
});

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Takes every element matching `name` out of the page; returns a function that puts them back. */
function removeElement(name: SelectorName): () => void {
  const removed = Array.from(document.querySelectorAll(SELECTORS[name])).map((element) => {
    const place = { element, parent: element.parentElement!, next: element.nextSibling };
    element.remove();
    return place;
  });
  return () => {
    for (const { element, parent, next } of removed.reverse()) parent.insertBefore(element, next);
  };
}

describe("findMissing", () => {
  it("lists missing required elements in order, only while in a room", () => {
    expect(findMissing()).toEqual([]);
    removeElement("clock");
    removeElement("canvas");
    expect(findMissing()).toEqual(["canvas", "clock"]);
    game.leaveRoom();
    expect(findMissing()).toEqual([]);
  });

  it("reports #game itself when it isn't in the page at all", () => {
    removeElement("gameRoot");
    expect(findMissing()).toEqual(["gameRoot"]);
  });

  it("checks every selector spec 02 §8 lists", () => {
    const section = spec02.split(/^## /m).find((part) => part.startsWith("8. Self-check")) ?? "";
    for (const name of ["gameRoot", ...REQUIRED_IN_ROOM]) expect(section).toContain(`\`${name}\``);
  });
});

describe("each selector the bot depends on, in a room", () => {
  // What else goes with it in the fake's markup (spec 02 doesn't fix the nesting).
  const cases: [SelectorName, RequiredElement[]][] = [
    ["canvas", ["canvas"]],
    ["wrapper", [...REQUIRED_IN_ROOM]],
    ["wordContainer", ["wordContainer", "wordText"]],
    ["wordText", ["wordText"]],
    ["clock", ["clock"]],
    ["tools", ["tools"]],
    ["colors", ["colors"]],
    ["sizes", ["sizes"]],
    ["wordChoices", ["wordChoices"]],
  ];

  it.each(cases)("%s missing for 5 s is reported", async (name, expected) => {
    removeElement(name);
    check.start();
    await wait(SELF_CHECK_GRACE_MS - 1);
    expect(events).toEqual([]);
    await wait(1);
    expect(events).toEqual([["broken", expected]]);
  });

  it("covers every entry of REQUIRED_IN_ROOM", () => {
    expect(cases.map(([name]) => name).sort()).toEqual([...REQUIRED_IN_ROOM].sort());
  });
});

describe("#game missing from the page", () => {
  it("is reported 5 s after load", async () => {
    removeElement("gameRoot");
    check.start(); // switch ON at load
    await wait(SELF_CHECK_GRACE_MS - 1);
    expect(events).toEqual([]);
    await wait(1);
    expect(events).toEqual([["broken", ["gameRoot"]]]);
    expect(check.isBroken()).toBe(true);
  });

  it("is reported at the first check when switched on more than 5 s after load", async () => {
    await wait(60_000);
    removeElement("gameRoot");
    check.start();
    expect(events).toEqual([["broken", ["gameRoot"]]]);
  });

  it("appearing within 5 s of load is fine, and hidden (home screen) is fine", async () => {
    const restore = removeElement("gameRoot");
    check.start();
    await wait(4_000);
    restore();
    game.leaveRoom();
    await wait(60_000);
    expect(events).toEqual([]);
  });

  it("going away later counts from load, so it is reported at the next check", async () => {
    check.start();
    await wait(30_000);
    const restore = removeElement("gameRoot");
    await wait(1_000);
    expect(events).toEqual([["broken", ["gameRoot"]]]);
    restore();
    await wait(1_000);
    expect(events).toEqual([["broken", ["gameRoot"]], ["recovered"]]);
  });
});

describe("self-check", () => {
  it("#game visible but the canvas missing for 5 s → broken, shown as the spec's error status", async () => {
    removeElement("canvas");
    check.start();
    await wait(SELF_CHECK_GRACE_MS - 1);
    expect(events).toEqual([]);
    await wait(1);
    expect(events).toEqual([["broken", ["canvas"]]]);
    expect(check.isBroken()).toBe(true);
    expect(SKRIBBL_CHANGED_STATUS).toEqual({
      kind: "error",
      message: "skribbl.io changed — AutoSketch needs an update",
    });
    expect(spec02).toContain(`message:"${SKRIBBL_CHANGED_STATUS.message}"`);
    expect(spec05).toContain(SKRIBBL_CHANGED_STATUS.message);
  });

  it("an element that disappears mid-game is reported 5–6 s later", async () => {
    check.start();
    await wait(300);
    removeElement("clock"); // seen missing by the check at 1 s
    await wait(5_699); // 5,999 ms after start
    expect(events).toEqual([]);
    await wait(1);
    expect(events).toEqual([["broken", ["clock"]]]);
  });

  it("a healthy room never reports", async () => {
    check.start();
    game.startMyTurn("cat", 80);
    await wait(60_000);
    game.endTurn();
    await wait(60_000);
    expect(events).toEqual([]);
  });

  it("missing for less than 5 s is fine, and the 5 s start again after", async () => {
    const restore = removeElement("canvas");
    check.start();
    await wait(4_000);
    restore();
    await wait(1_000); // the check at 5 s finds everything back
    removeElement("canvas"); // first seen missing again by the check at 6 s
    await wait(SELF_CHECK_GRACE_MS + 999);
    expect(events).toEqual([]);
    await wait(1);
    expect(events).toEqual([["broken", ["canvas"]]]);
  });

  it("outside a room, missing elements don't count; joining one starts the 5 s", async () => {
    game.leaveRoom();
    removeElement("canvas");
    check.start();
    await wait(60_000);
    expect(events).toEqual([]);
    game.joinRoom(); // first seen by the check at 61 s
    await wait(SELF_CHECK_GRACE_MS + 999);
    expect(events).toEqual([]);
    await wait(1);
    expect(events).toEqual([["broken", ["canvas"]]]);
  });

  it("reports once per spell, recovery once, and a new spell again", async () => {
    const restore = removeElement("canvas");
    check.start();
    await wait(30_000);
    expect(events).toEqual([["broken", ["canvas"]]]);
    restore();
    await wait(1_000);
    expect(events).toEqual([["broken", ["canvas"]], ["recovered"]]);
    expect(check.isBroken()).toBe(false);
    await wait(10_000);
    removeElement("canvas");
    await wait(SELF_CHECK_GRACE_MS + 1_000);
    expect(events).toEqual([["broken", ["canvas"]], ["recovered"], ["broken", ["canvas"]]]);
  });

  it("leaving the room while broken counts as recovered", async () => {
    removeElement("canvas");
    check.start();
    await wait(SELF_CHECK_GRACE_MS);
    game.leaveRoom();
    await wait(1_000);
    expect(events).toEqual([["broken", ["canvas"]], ["recovered"]]);
  });
});

describe("switch OFF", () => {
  it("does nothing before start()", async () => {
    removeElement("canvas");
    await wait(60_000);
    expect(events).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(check.isRunning()).toBe(false);
  });

  it("stop() cancels the pending report and the timer; start() again begins a new 5 s", async () => {
    removeElement("canvas");
    check.start();
    await wait(3_000);
    check.stop();
    expect(vi.getTimerCount()).toBe(0);
    await wait(60_000);
    expect(events).toEqual([]);
    check.start();
    await wait(SELF_CHECK_GRACE_MS - 1);
    expect(events).toEqual([]);
    await wait(1);
    expect(events).toEqual([["broken", ["canvas"]]]);
  });

  it("stop() while broken forgets it without a recovery event", async () => {
    removeElement("canvas");
    check.start();
    await wait(SELF_CHECK_GRACE_MS);
    check.stop();
    expect(check.isBroken()).toBe(false);
    expect(events).toEqual([["broken", ["canvas"]]]);
  });

  it("start() twice runs one timer", () => {
    check.start();
    check.start();
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("onError (T6.1)", () => {
  it("gets what the interval's check throws, and keeps checking", async () => {
    check.stop();
    const errors: unknown[] = [];
    let calls = 0;
    check = createSelfCheck({
      onBroken() {
        calls += 1;
        throw new Error("report failed");
      },
      onRecovered() {},
      now: () => Date.now(),
      onError: (error) => errors.push(error),
    });
    check.start();
    const putBack = removeElement("clock");
    await wait(SELF_CHECK_GRACE_MS + SELF_CHECK_INTERVAL_MS);
    expect(calls).toBe(1);
    expect(errors.map((e) => (e as Error).message)).toEqual(["report failed"]);
    putBack();
    await wait(SELF_CHECK_INTERVAL_MS);
    expect(check.isBroken()).toBe(false); // still checking after the error
  });

  it("without onError, the interval's error is thrown as before", async () => {
    check.stop();
    check = createSelfCheck({
      onBroken() {
        throw new Error("report failed");
      },
      onRecovered() {},
      now: () => Date.now(),
    });
    check.start();
    removeElement("clock");
    await expect(wait(SELF_CHECK_GRACE_MS + SELF_CHECK_INTERVAL_MS)).rejects.toThrow(
      "report failed",
    );
  });
});
