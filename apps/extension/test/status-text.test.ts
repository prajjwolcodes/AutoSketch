// The popup's status line (docs/specs/05-extension-ui.md §2, status texts; T5.2).
import type { Status } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { describeStatus } from "../src/popup/status-text";

const on = { enabled: true, skribblTabOpen: true };

describe("describeStatus", () => {
  it.each<[Status, string]>([
    [{ kind: "idle" }, "Waiting for your turn…"],
    [{ kind: "fetching", word: "giraffe" }, "Finding a drawing for 'giraffe'…"],
    [{ kind: "done", word: "giraffe" }, "Drew 'giraffe'"],
    [
      { kind: "no-match", word: "zebra crossing" },
      "No drawing for 'zebra crossing'. Drop or paste an image on the skribbl.io page to draw it, or draw it yourself.",
    ],
    [{ kind: "no-time", word: "giraffe" }, "Not enough time to draw 'giraffe'"],
    [{ kind: "late-start" }, "Turned on mid-turn, so I'll draw next turn"],
    [{ kind: "aborted", reason: "switched-off" }, "Stopped (you switched it off)"],
    [{ kind: "aborted", reason: "user-drew" }, "Stopped (you started drawing)"],
    [{ kind: "aborted", reason: "turn-ended" }, "Stopped (turn ended)"],
    [
      { kind: "error", message: "skribbl.io changed — AutoSketch needs an update" },
      "skribbl.io changed — AutoSketch needs an update",
    ],
  ])("%j reads %j, with no progress bar", (status, text) => {
    expect(describeStatus(status, on)).toEqual({ text, progress: null });
  });

  it("drawing reads \"Drawing 'X'…\" with the progress", () => {
    expect(describeStatus({ kind: "drawing", word: "giraffe", progress: 0.6 }, on)).toEqual({
      text: "Drawing 'giraffe'…",
      progress: 0.6,
    });
  });

  it("keeps the progress within 0–1", () => {
    const at = (progress: number) =>
      describeStatus({ kind: "drawing", word: "cat", progress }, on).progress;
    expect(at(-0.5)).toBe(0);
    expect(at(0)).toBe(0);
    expect(at(1)).toBe(1);
    expect(at(1.7)).toBe(1);
  });

  it("the switch wins: OFF reads 'AutoSketch is off' whatever status is stored", () => {
    const off = { enabled: false, skribblTabOpen: true };
    for (const status of [
      { kind: "off" },
      { kind: "idle" },
      { kind: "drawing", word: "cat", progress: 0.5 },
      { kind: "error", message: "boom" },
    ] satisfies Status[]) {
      expect(describeStatus(status, off)).toEqual({ text: "AutoSketch is off", progress: null });
    }
  });

  it("ON with no skribbl.io tab: 'Open skribbl.io to start', for idle and for nothing reported yet", () => {
    const noTab = { enabled: true, skribblTabOpen: false };
    expect(describeStatus({ kind: "idle" }, noTab).text).toBe("Open skribbl.io to start");
    expect(describeStatus({ kind: "off" }, noTab).text).toBe("Open skribbl.io to start");
    // Only idle-like statuses depend on the tab.
    expect(describeStatus({ kind: "done", word: "cat" }, noTab).text).toBe("Drew 'cat'");
  });

  it("ON, but the content script hasn't reported yet (status still off): reads like idle", () => {
    expect(describeStatus({ kind: "off" }, on)).toEqual({
      text: "Waiting for your turn…",
      progress: null,
    });
  });
});
