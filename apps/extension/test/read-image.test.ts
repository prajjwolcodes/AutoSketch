// Reading an image (docs/specs/09-image-fallback.md §3 "Read", §4 step 1, T10.3) with stand-ins for the
// browser's decoder and canvas, which happy-dom doesn't have: the limits, the steps to the small copy,
// and that nothing is left behind. Real files of every type are in e2e/image-drop.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS, readImage } from "../src/image/read-image";

type Size = { width: number; height: number };

/** What the browser finds in the file. */
let picture: Size & { loads: boolean; decodes: boolean };
/** Everything that was done, in order. */
let steps: string[];
/** The size of each copy that was drawn, and how smoothly. */
let copies: string[];
let smoothing: Set<string>;
let canvasWorks: boolean;

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  set src(url: string) {
    steps.push(`load ${url}`);
    queueMicrotask(() => {
      if (!picture.loads) return this.onerror?.();
      this.naturalWidth = picture.width;
      this.naturalHeight = picture.height;
      this.onload?.();
    });
  }
  decode(): Promise<void> {
    steps.push("decode");
    return picture.decodes ? Promise.resolve() : Promise.reject(new Error("broken"));
  }
}

class FakeCanvas {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  getContext() {
    if (!canvasWorks) return null;
    return {
      canvas: this,
      imageSmoothingQuality: "low",
      drawImage(source: FakeImage | FakeCanvas, x: number, y: number, w: number, h: number) {
        const from = source instanceof FakeCanvas ? `${source.width}×${source.height}` : "image";
        copies.push(`${from} → ${x},${y} ${w}×${h}`);
        smoothing.add(this.imageSmoothingQuality);
      },
      getImageData: (x: number, y: number, width: number, height: number) => ({ width, height }),
    };
  }
}

beforeEach(() => {
  picture = { width: 480, height: 360, loads: true, decodes: true };
  steps = [];
  copies = [];
  smoothing = new Set();
  canvasWorks = true;
  vi.stubGlobal("Image", FakeImage);
  vi.stubGlobal("OffscreenCanvas", FakeCanvas);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:cat");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => steps.push(`forget ${url}`));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const file = (type = "image/png", size = 1_000) =>
  Object.defineProperty(new Blob(["…"], { type }), "size", { value: size });
const DONE = ["load blob:cat", "decode", "forget blob:cat"];

describe("readImage", () => {
  it("gives the small copy, and forgets the image", async () => {
    const page = document.documentElement.outerHTML;
    expect(await readImage(file(), "medium")).toEqual({ width: 240, height: 180 });
    expect(steps).toEqual(DONE);
    expect(document.documentElement.outerHTML).toBe(page); // the image was never in it
  });

  it.each<[string, () => void]>([
    ["doesn't load", () => (picture.loads = false)],
    ["doesn't decode", () => (picture.decodes = false)],
    ["has no size", () => (picture.width = 0)],
    ["has no height", () => (picture.height = 0)],
  ])("one that %s is not an image, and is forgotten", async (_, breakIt) => {
    breakIt();
    expect(await readImage(file(), "medium")).toBe("not-an-image");
    expect(steps.at(-1)).toBe("forget blob:cat");
    expect(copies).toEqual([]);
  });

  it("over 20 MB: too big, and not even loaded", async () => {
    expect(MAX_IMAGE_BYTES).toBe(20 * 1024 * 1024);
    expect(await readImage(file("image/png", MAX_IMAGE_BYTES + 1), "medium")).toBe("too-big");
    expect(steps).toEqual([]);
    expect(await readImage(file("image/png", MAX_IMAGE_BYTES), "medium")).not.toBe("too-big");
  });

  it("over 50 megapixels: too big, and not decoded", async () => {
    expect(MAX_IMAGE_PIXELS).toBe(50e6);
    picture = { ...picture, width: 10_000, height: 5_001 };
    expect(await readImage(file(), "medium")).toBe("too-big");
    expect(steps).toEqual(["load blob:cat", "forget blob:cat"]);
    picture.height = 5_000;
    expect(await readImage(file(), "medium")).not.toBe("too-big");
  });

  it("an SVG has no pixels to count, and is drawn at the level's size at once", async () => {
    picture = { ...picture, width: 100_000, height: 50_000 };
    expect(await readImage(file("image/svg+xml"), "medium")).toEqual({ width: 240, height: 120 });
    picture = { ...picture, width: 24, height: 24 };
    expect(await readImage(file("image/svg+xml"), "high")).toEqual({ width: 320, height: 320 });
    expect(copies).toEqual(["image → 0,0 240×120", "image → 0,0 320×320"]);
  });

  it("a big image is halved step by step; the last step is less than three times smaller", async () => {
    picture = { ...picture, width: 4_000, height: 3_000 };
    expect(await readImage(file(), "low")).toEqual({ width: 128, height: 96 });
    expect(copies).toEqual([
      "image → 0,0 2000×1500",
      "2000×1500 → 0,0 1000×750",
      "1000×750 → 0,0 500×375",
      "500×375 → 0,0 250×188",
      "250×188 → 0,0 128×96",
    ]);
    expect([...smoothing]).toEqual(["high"]);

    copies = [];
    picture = { ...picture, width: 1_000, height: 500 };
    await readImage(file(), "medium"); // half of 500 would be nearly the small copy already
    expect(copies).toEqual(["image → 0,0 500×250", "500×250 → 0,0 240×120"]);
  });

  it("a small one keeps its size", async () => {
    picture = { ...picture, width: 200, height: 100 };
    expect(await readImage(file(), "high")).toEqual({ width: 200, height: 100 });
    expect(copies).toEqual(["image → 0,0 200×100"]);
  });

  it("anything unexpected is an error, and the image is forgotten all the same", async () => {
    canvasWorks = false;
    await expect(readImage(file(), "medium")).rejects.toThrow("no canvas");
    expect(steps).toEqual(DONE);
  });
});
