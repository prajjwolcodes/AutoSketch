// T3.5: the self-check on the fake skribbl.io page (docs/specs/02-skribbl-integration.md §8).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import spec02 from "../../../docs/specs/02-skribbl-integration.md?raw";
import spec05 from "../../../docs/specs/05-extension-ui.md?raw";
import { SELECTORS, type SelectorName } from "../src/skribbl/selectors";
import {
  createSelfCheck,
  findMissing,
  SELF_CHECK_GRACE_MS,
  SKRIBBL_CHANGED_STATUS,
  type RequiredElement,
  type SelfCheck,
} from "../src/skribbl/self-check";
import { createFakeGame, type FakeGame } from "./fixtures/fake-game";

let game: FakeGame;
let check: SelfCheck;
let events: (["broken", RequiredElement[]] | ["recovered"])[];

beforeEach(() => {
  vi.useFakeTimers();
  events = [];
  game = createFakeGame(); // in a room
  check = createSelfCheck({
    onBroken: (missing) => events.push(["broken", missing]),
    onRecovered: () => events.push(["recovered"]),
  });
});

afterEach(() => {
  check.stop();
  game.dispose();
  vi.useRealTimers();
});

const $ = (name: SelectorName) => document.querySelector<HTMLElement>(SELECTORS[name])!;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Takes `name`'s element out of the page; returns a function that puts it back. */
function removeElement(name: SelectorName): () => void {
  const element = $(name);
  const parent = element.parentElement!;
  const next = element.nextSibling;
  element.remove();
  return () => parent.insertBefore(element, next);
}

describe("findMissing", () => {
  it("lists missing required elements in order, only while in a room", () => {
    expect(findMissing()).toEqual([]);
    removeElement("wordContainer");
    removeElement("canvas");
    expect(findMissing()).toEqual(["canvas", "wordContainer"]);
    game.leaveRoom();
    expect(findMissing()).toEqual([]);
  });

  it("finds nothing missing on a page without #game", () => {
    removeElement("gameRoot");
    expect(findMissing()).toEqual([]);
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
    removeElement("wordContainer"); // seen missing by the check at 1 s
    await wait(5_699); // 5,999 ms after start
    expect(events).toEqual([]);
    await wait(1);
    expect(events).toEqual([["broken", ["wordContainer"]]]);
  });

  it("reports every element missing at that moment", async () => {
    removeElement("wrapper"); // also takes the canvas and #game-word with it
    check.start();
    await wait(SELF_CHECK_GRACE_MS);
    expect(events).toEqual([["broken", ["canvas", "wrapper", "wordContainer"]]]);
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
