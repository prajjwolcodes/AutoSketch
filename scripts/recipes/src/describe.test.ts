// The areas printed for whoever writes a recipe are the ones that its fills will find.
import {
  composeScene,
  PART_BRUSH,
  type LibraryDrawing,
  type RegionName,
  type Stroke,
} from "@autosketch/shared";
import { describe as group, expect, it } from "vitest";
import { areasOf, describe } from "./describe";
import { CANVAS } from "./render";

const rect = (x: number, y: number, w: number, h: number): Stroke => [
  [x, x + w, x + w, x, x],
  [y, y, y + h, y + h, y],
];
/** A small roof on a large wall, and a chimney pot that is too small to fill. */
const house: LibraryDrawing = {
  id: "house",
  strokes: [rect(0, 0, 200, 60), rect(0, 60, 200, 140), rect(100, 100, 3, 3)],
};
/** Open at the foot. */
const arch: LibraryDrawing = {
  id: "arch",
  strokes: [
    [
      [0, 0, 100, 100],
      [200, 0, 0, 200],
    ],
  ],
};
const onGrass = { ground: "grass", floats: false } as const;

group("areasOf", () => {
  it("gives each closed area its rank, share, box and centre, in the drawing's own box", () => {
    const [wall, roof, ...others] = areasOf(house, { ground: "none", floats: false });
    expect(others).toEqual([]);
    expect(wall).toMatchObject({ rank: 1 });
    expect(wall!.percent).toBeGreaterThan(60);
    expect(wall!.percent).toBeLessThan(70);
    expect(wall!.from.y).toBeCloseTo(0.31, 1);
    expect(wall!.to.y).toBeCloseTo(0.99, 1);
    expect(wall!.from.x).toBeCloseTo(0.02, 1);
    expect(wall!.to.x).toBeCloseTo(0.98, 1);
    expect(wall!.centroid.x).toBeCloseTo(0.5, 1);
    expect(wall!.centroid.y).toBeCloseTo(0.65, 1);
    expect(roof).toMatchObject({ rank: 2 });
    expect(roof!.centroid.y).toBeCloseTo(0.15, 1);
  });

  it("counts what the ground closes, if the drawing stands on it", () => {
    expect(areasOf(arch, onGrass)).toHaveLength(1);
    // Snow has the highest waves: the feet must reach down to them.
    expect(areasOf(arch, { ground: "snow", floats: false })).toHaveLength(1);
    expect(areasOf(arch, { ground: "grass", floats: true })).toEqual([]);
    expect(areasOf(arch, { ground: "none", floats: false })).toEqual([]);
  });

  it("is what a recipe's fills find: by rank, and by the printed spot", () => {
    const pressed = (region: RegionName) =>
      composeScene(
        {
          word: "house",
          subject: "house",
          fills: [{ region, colour: "Red" }],
          background: { colour: "Skyblue", ground: "grass" },
        },
        { ...CANVAS, brush: 10, partBrush: PART_BRUSH, library: () => [house] },
      ).steps.find(({ layer }) => layer === "fills")?.points;
    const [wall, roof] = areasOf(house, onGrass);
    expect(pressed("largest")).toBeDefined();
    expect(pressed(wall!.press)).toEqual(pressed("largest"));
    expect(pressed(roof!.centroid)).toEqual(pressed("2nd"));
    expect(pressed("2nd")).not.toEqual(pressed("largest"));
  });
});

group("describe", () => {
  it("prints a line per area, largest first", () => {
    const [head, ...lines] = describe(house, 3, onGrass).split("\n");
    expect(head).toBe("  [3] house: 2 closed");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(
      /^ +1 +6\d\.\d% {2}box 0\.\d\d,0\.\d\d to 0\.\d\d,0\.\d\d {2}centroid 0\.50,0\.6\d {2}press 0\.\d\d,0\.\d\d$/,
    );
  });

  it("says so if nothing is closed", () => {
    expect(describe(arch, 0, { ground: "none", floats: false })).toBe("  [0] arch: no closed area");
  });
});
