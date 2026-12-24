// Drops and pastes on their own (docs/specs/09-image-fallback.md §3, T10.3). What happens with an
// image is in controller.test.ts; real files and a real clipboard are in e2e/image-drop.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createImageDrop, type ImageDrop } from "../src/skribbl/image-drop";
import { imageFile, sendDrag, sendPaste, type Carried } from "./fixtures/user-input";

const PNG = imageFile();
const TEXT_FILE = new File(["hello"], "notes.txt", { type: "text/plain" });
const UNKNOWN = new File(["…"], "picture.xyz", { type: "" });
const LINK = "https://example.com/cat";

let calls: unknown[][];
let imageDrop: ImageDrop;
let place: HTMLElement;

beforeEach(() => {
  calls = [];
  document.body.innerHTML =
    '<main><canvas></canvas></main><input id="text"><textarea></textarea>' +
    '<div id="editable" contenteditable="true"><b>bold</b></div>';
  place = document.querySelector("canvas")!;
  imageDrop = createImageDrop({
    document,
    onImage: (file) => calls.push(["image", file.name]),
    onNoImage: (reason) => calls.push(["no image", reason]),
    onHold: (held) => calls.push(["held", held]),
    onError: (error) => calls.push(["error", error]),
  });
  imageDrop.start();
});

afterEach(() => {
  imageDrop.stop();
  document.body.replaceChildren();
});

/** Drags something over the page and drops it there; says whether the page took it. */
function dragAndDrop(carried: Carried): boolean[] {
  return (["dragenter", "dragover", "drop"] as const).map(
    (type) => sendDrag(type, place, carried).event.defaultPrevented,
  );
}

describe("dropped", () => {
  it("an image: held, then given, once each", () => {
    expect(dragAndDrop({ files: [PNG] })).toEqual([true, true, true]);
    expect(calls).toEqual([
      ["held", true],
      ["held", false],
      ["image", "cat.png"],
    ]);
  });

  it("anywhere on the page, and the cursor says that it is copied", () => {
    for (const target of [document.body, document.querySelector("#text")!, document]) {
      const { event, dataTransfer } = sendDrag("dragover", target, { files: [PNG] });
      expect(event.defaultPrevented).toBe(true);
      expect(dataTransfer.dropEffect).toBe("copy");
      expect(sendDrag("drop", target, { files: [PNG] }).event.defaultPrevented).toBe(true);
    }
    expect(calls.filter(([what]) => what === "image")).toHaveLength(3);
  });

  it.each<[string, Carried, unknown[]]>([
    [
      "the first image of several files",
      { files: [TEXT_FILE, UNKNOWN, PNG] },
      ["image", "cat.png"],
    ],
    [
      "a file without a type, to be tried",
      { files: [TEXT_FILE, UNKNOWN] },
      ["image", "picture.xyz"],
    ],
    ["a photo", { files: [imageFile("cat.jpg", "image/jpeg")] }, ["image", "cat.jpg"]],
    ["an SVG", { files: [imageFile("cat.svg", "image/svg+xml")] }, ["image", "cat.svg"]],
    ["an image that comes with its link", { files: [PNG], link: LINK }, ["image", "cat.png"]],
    ["another kind of file", { files: [TEXT_FILE] }, ["no image", "not-an-image"]],
    [
      "another kind of file with a link",
      { files: [TEXT_FILE], link: LINK },
      ["no image", "not-an-image"],
    ],
    ["only a link", { link: LINK, text: LINK }, ["no image", "only-a-link"]],
  ])("%s", (_, carried, expected) => {
    expect(dragAndDrop(carried)).toEqual([true, true, true]); // else it would open in a new tab
    expect(calls.at(-1)).toEqual(expected);
    expect(calls.filter(([what]) => what !== "held")).toHaveLength(1);
  });

  it("files that never come: not an image", () => {
    const { event } = sendDrag("drop", place, {});
    expect(event.defaultPrevented).toBe(false);
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "isTrusted", { value: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], files: [] } });
    place.dispatchEvent(drop);
    expect(calls).toEqual([["no image", "not-an-image"]]);
  });

  it("text is left to the page", () => {
    expect(dragAndDrop({ text: "hello" })).toEqual([false, false, false]);
    expect(sendDrag("dragover", place, { text: "hello" }).dataTransfer.dropEffect).toBe("none");
    expect(calls).toEqual([]);
  });
});

describe("held over the page", () => {
  it("images and links are; other files are taken, but nothing says so", () => {
    for (const [carried, held] of [
      [{ files: [PNG] }, true],
      [{ files: [TEXT_FILE, PNG] }, true],
      [{ link: LINK }, true],
      [{ files: [TEXT_FILE] }, false],
      [{ files: [UNKNOWN] }, false],
    ] as [Carried, boolean][]) {
      calls = [];
      expect(sendDrag("dragenter", place, carried).event.defaultPrevented).toBe(true);
      expect(calls).toEqual(held ? [["held", true]] : []);
      sendDrag("dragleave", place, carried);
    }
  });

  it("until it leaves the window or goes into a frame, not between two elements", () => {
    const carried = { files: [PNG] };
    sendDrag("dragenter", place, carried);
    sendDrag("dragleave", place, carried, { relatedTarget: document.body });
    expect(calls).toEqual([["held", true]]);
    sendDrag("dragleave", document.body, carried, { relatedTarget: null });
    expect(calls).toEqual([
      ["held", true],
      ["held", false],
    ]);
    sendDrag("dragenter", place, carried);
    sendDrag("dragleave", place, carried, { relatedTarget: document.createElement("iframe") });
    expect(calls.slice(2)).toEqual([
      ["held", true],
      ["held", false],
    ]);
  });
});

describe("pasted", () => {
  it("an image: the first one, and nobody else gets it", () => {
    const event = sendPaste(document.body, { files: [TEXT_FILE, PNG, imageFile("dog.png")] });
    expect(event.defaultPrevented).toBe(true);
    expect(calls).toEqual([["image", "cat.png"]]);
  });

  describe.each(["#text", "textarea", "#editable", "#editable b", "a shadow root's field"])(
    "with the cursor in %s",
    (selector) => {
      let field: Element;
      let heard: Event[];
      beforeEach(() => {
        const root = document.querySelector("main")!.attachShadow({ mode: "open" });
        root.innerHTML = "<input>";
        field = selector.startsWith("a shadow")
          ? root.querySelector("input")!
          : document.querySelector(selector)!;
        heard = [];
        field.addEventListener("paste", (event) => heard.push(event));
      });

      it.each<[string, Carried]>([
        ["text", { text: "hi" }],
        ["text with an image", { files: [PNG], text: "hi" }],
        ["text with an image and HTML", { files: [PNG], text: "hi", html: "<b>hi</b>" }],
      ])("%s is the field's", (_, carried) => {
        expect(sendPaste(field, carried).defaultPrevented).toBe(false);
        expect(heard).toHaveLength(1);
        expect(calls).toEqual([]);
      });

      it.each<[string, Carried]>([
        ["an image alone", { files: [PNG] }],
        ["an image as a browser copies it", { files: [PNG], html: '<img src="cat.png">' }],
      ])("%s is ours, and the field doesn't hear of it", (_, carried) => {
        expect(sendPaste(field, carried).defaultPrevented).toBe(true);
        expect(heard).toEqual([]);
        expect(calls).toEqual([["image", "cat.png"]]);
      });
    },
  );

  it("with the cursor elsewhere, an image counts with text too", () => {
    for (const target of [document.body, place, document]) {
      const event = sendPaste(target, { files: [PNG], text: "hi" });
      expect(event.defaultPrevented).toBe(true);
    }
    expect(calls).toHaveLength(3);
  });

  it("without an image: left alone anywhere", () => {
    const kinds = [{ text: "hi" }, { files: [TEXT_FILE] }, { files: [UNKNOWN] }, { html: "x" }, {}];
    for (const target of [document.body, document.querySelector("#text")!]) {
      const heard = vi.fn();
      target.addEventListener("paste", heard);
      for (const carried of kinds) expect(sendPaste(target, carried).defaultPrevented).toBe(false);
      expect(heard).toHaveBeenCalledTimes(kinds.length);
      target.removeEventListener("paste", heard);
    }
    expect(calls).toEqual([]);
  });
});

it("only the user's own events count, not those of the page's scripts", () => {
  const byScript = { trusted: false };
  for (const type of ["dragenter", "dragover", "drop"] as const) {
    const { event } = sendDrag(type, place, { files: [PNG] }, byScript);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(sendPaste(document.body, { files: [PNG] }, byScript).defaultPrevented).toBe(false);
  expect(calls).toEqual([]);

  sendDrag("dragenter", place, { files: [PNG] });
  sendDrag("dragleave", place, { files: [PNG] }, byScript);
  expect(calls).toEqual([["held", true]]);
});

it("hears of each before the page does, which can't keep it from us", () => {
  for (const type of ["dragenter", "dragover", "dragleave", "drop", "paste"]) {
    place.addEventListener(type, (event) => event.stopPropagation());
  }
  expect(dragAndDrop({ files: [PNG] })).toEqual([true, true, true]);
  sendDrag("dragenter", place, { files: [PNG] });
  sendDrag("dragleave", place, { files: [PNG] });
  expect(sendPaste(place, { files: [PNG] }).defaultPrevented).toBe(true);
  expect(calls.map(([what, value]) => value ?? what)).toEqual([
    ...[true, false, "cat.png"],
    ...[true, false],
    "cat.png",
  ]);
});

it("listens only between start() and stop()", () => {
  sendDrag("dragenter", place, { files: [PNG] });
  calls = [];
  imageDrop.stop();
  expect(dragAndDrop({ files: [PNG] })).toEqual([false, false, false]);
  sendDrag("dragleave", place, { files: [PNG] });
  expect(sendPaste(document.body, { files: [PNG] }).defaultPrevented).toBe(false);
  expect(calls).toEqual([]);

  const added = vi.spyOn(document, "addEventListener");
  const removed = vi.spyOn(document, "removeEventListener");
  imageDrop.start(); // nothing is held any more
  sendDrag("dragover", place, { files: [PNG] });
  expect(calls).toEqual([["held", true]]);
  imageDrop.stop();
  expect(added).toHaveBeenCalledTimes(5);
  expect(removed.mock.calls).toEqual(added.mock.calls);
  vi.restoreAllMocks();
});

it("an error goes to onError, not to the page", () => {
  imageDrop.stop();
  const error = new Error("boom");
  const onError = vi.fn<(error: unknown) => void>();
  const throws = () => {
    throw error;
  };
  imageDrop = createImageDrop({
    document,
    onImage: throws,
    onNoImage: throws,
    onHold: throws,
    onError,
  });
  imageDrop.start();
  sendDrag("dragover", place, { files: [PNG] });
  sendDrag("drop", place, { files: [TEXT_FILE] });
  sendPaste(document.body, { files: [PNG] });
  expect(onError.mock.calls).toEqual([[error], [error], [error]]);
});
