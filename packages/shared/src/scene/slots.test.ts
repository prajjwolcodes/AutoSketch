import { describe, expect, it } from "vitest";
import type { Stroke } from "../drawing";
import { drawPrimitive, groundLine, GROUND_STYLES, PRIMITIVE_STYLES } from "./primitives";
import { PRIMITIVES } from "./recipe";
import { boxAround, letDown, placeIn, SLOT_BOXES, slotBox, stands, type BoxSlot } from "./slots";

const SLOTS = Object.keys(SLOT_BOXES) as BoxSlot[];
const grass = { ground: "grass" } as const;
const none = { ground: "none" } as const;

describe("letDown", () => {
  const legs = (foot: number) => [
    [
      { x: 2, y: 0 },
      { x: 2, y: foot },
    ],
    [
      { x: 5, y: 0 },
      { x: 5, y: foot },
    ],
  ];
  const feet = (strokes: ReturnType<typeof legs>) => strokes.map((stroke) => stroke[1]?.y);

  it("lowers a drawing to the lowest point of the line under it, not beside it", () => {
    expect(feet(letDown(legs(10), [99, 99, 10, 11, 12, 13, 99]))).toEqual([13, 13]);
    expect(feet(letDown(legs(10), [99, 99, 13, 11, 12, 10, 99]))).toEqual([13, 13]);
    expect(letDown(legs(10), [99, 99, 10, 11, 13, 12, 99])[0]).toEqual([
      { x: 2, y: 3 },
      { x: 2, y: 13 },
    ]);
  });

  it("never lifts one: a hull stays in the water", () => {
    expect(feet(letDown(legs(10), [7, 7, 7, 7, 7, 7]))).toEqual([10, 10]);
  });

  it("leaves nothing as it is", () => {
    expect(letDown([], [1, 2])).toEqual([]);
  });
});

describe("slotBox", () => {
  it("lies on the canvas for every slot, up to its full size", () => {
    for (const slot of SLOTS) {
      for (const setting of [
        grass,
        none,
        { ground: "water", floats: true, topped: true } as const,
      ]) {
        const { x, y, width, height } = slotBox(slot, 1, 800, 600, setting);
        expect(Math.min(x, y), slot).toBeGreaterThanOrEqual(0);
        expect(x + width, slot).toBeLessThanOrEqual(800);
        expect(y + height, slot).toBeLessThanOrEqual(600);
      }
    }
  });

  it("keeps the side slots clear of the subject's", () => {
    const main = slotBox("main", 1, 800, 600, grass);
    for (const slot of SLOTS.filter((name) => name.endsWith("-left"))) {
      const { x, width } = slotBox(slot, 1, 800, 600, grass);
      expect(x + width).toBeLessThanOrEqual(main.x);
    }
    for (const slot of SLOTS.filter((name) => name.endsWith("-right"))) {
      expect(slotBox(slot, 1, 800, 600, grass).x).toBeGreaterThanOrEqual(main.x + main.width);
    }
  });

  it("stands the subject on the ground, sunk a little into water; else it is in the middle", () => {
    const foot = (setting: Parameters<typeof slotBox>[4], scale = 1) => {
      const { y, height } = slotBox("main", scale, 800, 600, setting);
      return y + height;
    };
    expect(foot(grass)).toBe(480);
    expect(foot(grass, 0.5)).toBe(480);
    expect(foot({ ground: "water" })).toBe(510);
    expect(foot({ ground: "grass", floats: true })).toBeLessThan(480);
    const { y, height } = slotBox("main", 1, 800, 600, none);
    expect(y + height / 2).toBeCloseTo(300, 0);
    expect(slotBox("main", 1, 800, 600, { ...grass, topped: true }).y).toBe(132);
  });

  it("grows a part from its outer corner, and shrinks it about its middle or on its foot", () => {
    const left = slotBox("sky-left", 1, 800, 600, grass);
    expect(slotBox("sky-left", 1.5, 800, 600, grass)).toMatchObject({ x: left.x, y: left.y });
    const right = slotBox("sky-right", 1, 800, 600, grass);
    const larger = slotBox("sky-right", 1.5, 800, 600, grass);
    expect(larger.x + larger.width).toBe(right.x + right.width);
    expect(larger.y).toBe(right.y);
    const small = slotBox("sky-left", 0.5, 800, 600, grass);
    expect(small.y + small.height / 2).toBeCloseTo(left.y + left.height / 2, 0);
    for (const scale of [0.4, 1, 1.6]) {
      const { y, height } = slotBox("ground-right", scale, 800, 600, none);
      expect(y + height).toBe(480);
    }
  });
});

it("stands: on the ground, or on the subject's box if there is ground under it", () => {
  expect(stands("ground-left", none)).toBe(true);
  expect(stands("sky-left", grass)).toBe(false);
  expect(stands("main", grass)).toBe(true);
  expect(stands("main", none)).toBe(false);
  expect(stands("main", { ...grass, floats: true })).toBe(false);
});

describe("placeIn", () => {
  const stroke: Stroke = [
    [0, 200],
    [0, 50],
  ];
  const flat = { strokes: [stroke] };
  const box = { x: 100, y: 200, width: 101, height: 101 };

  it("fills the box, in its middle or standing on its bottom", () => {
    const middle = boxAround(placeIn(flat, box))!;
    expect(middle).toMatchObject({ x: 100, width: 101 });
    expect(Math.abs(middle.y + middle.height / 2 - 250)).toBeLessThanOrEqual(1);
    const standing = boxAround(placeIn(flat, box, true))!;
    expect(standing.y + standing.height).toBe(301);
  });

  it("has no box around nothing", () => {
    expect(boxAround([])).toBeNull();
    expect(boxAround([[{ x: 3, y: 4 }]])).toEqual({ x: 3, y: 4, width: 1, height: 1 });
  });
});

describe("the simple marks and the ground", () => {
  it("draws every mark inside its box", () => {
    const box = { x: 50, y: 70, width: 40, height: 30 };
    for (const primitive of PRIMITIVES) {
      const around = boxAround(drawPrimitive(primitive, box))!;
      expect(around.x, primitive).toBeGreaterThanOrEqual(50);
      expect(around.y, primitive).toBeGreaterThanOrEqual(70);
      expect(around.x + around.width, primitive).toBeLessThanOrEqual(90);
      expect(around.y + around.height, primitive).toBeLessThanOrEqual(100);
      expect(PRIMITIVE_STYLES[primitive].size.every((share) => share > 0 && share < 1)).toBe(true);
    }
  });

  it("runs the ground's line across the whole canvas, near its height", () => {
    for (const ground of Object.keys(GROUND_STYLES) as (keyof typeof GROUND_STYLES)[]) {
      const row = groundLine(ground, 0.8, 800, 600);
      expect(row).toHaveLength(800);
      expect(row.every((y) => Number.isInteger(y) && Math.abs(y - 480) <= 10)).toBe(true);
      expect(new Set(groundLine(ground, 0.6, 800, 600, true))).toEqual(new Set([360]));
    }
    expect(new Set(groundLine("grass", 0.8, 800, 600)).size).toBeGreaterThan(3);
  });
});
