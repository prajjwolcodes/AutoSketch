// The simple marks we draw ourselves (docs/specs/11-scene-recipes.md §4), each in a box of its own.
import type { Point } from "../drawing";
import type { ColourName } from "./palette";
import type { Ground, Primitive } from "./recipe";
import type { Box } from "./slots";

type PrimitiveStyle = {
  /** The box at scale 1, as shares of the canvas's height. */
  size: readonly [width: number, height: number];
  line: ColourName;
  pen: 4 | 10 | 20;
  /** Its lines, in shares of the box. */
  lines: readonly (readonly (readonly [number, number])[])[];
};

const WAVE = /* @__PURE__ */ Array.from(
  { length: 17 },
  (_, i) => [i / 16, 0.5 - 0.5 * Math.sin((i / 8) * 2 * Math.PI)] as const,
);

export const PRIMITIVE_STYLES: Record<Primitive, PrimitiveStyle> = {
  waves: { size: [0.16, 0.02], line: "White", pen: 4, lines: [WAVE] },
  rain: {
    size: [0.02, 0.06],
    line: "Seablue",
    pen: 4,
    lines: [
      [
        [1, 0],
        [0, 1],
      ],
    ],
  },
  snow: { size: [0.01, 0.01], line: "White", pen: 10, lines: [[[0.5, 0.5]]] },
  "motion-lines": {
    size: [0.2, 0.16],
    line: "Gray",
    pen: 4,
    lines: [
      [
        [0.3, 0],
        [1, 0],
      ],
      [
        [0, 0.5],
        [0.85, 0.5],
      ],
      [
        [0.3, 1],
        [1, 1],
      ],
    ],
  },
  sparkle: {
    size: [0.07, 0.07],
    line: "Yellow",
    pen: 4,
    lines: [
      [
        [0.5, 0],
        [0.5, 1],
      ],
      [
        [0, 0.5],
        [1, 0.5],
      ],
      [
        [0.25, 0.25],
        [0.75, 0.75],
      ],
      [
        [0.75, 0.25],
        [0.25, 0.75],
      ],
    ],
  },
  dots: { size: [0.01, 0.01], line: "Red", pen: 20, lines: [[[0.5, 0.5]]] },
};

export function drawPrimitive(primitive: Primitive, box: Box): Point[][] {
  return PRIMITIVE_STYLES[primitive].lines.map((line) =>
    line.map(([x, y]) => ({
      x: Math.round(box.x + x * (box.width - 1)),
      y: Math.round(box.y + y * (box.height - 1)),
    })),
  );
}

/** A ground's colours and the shape of its line. */
export const GROUND_STYLES: Record<
  Exclude<Ground, "none">,
  { fill: ColourName; bumps: number; height: number }
> = {
  grass: { fill: "Green", bumps: 3, height: 0.006 },
  sand: { fill: "Beige", bumps: 2, height: 0.008 },
  water: { fill: "Seablue", bumps: 9, height: 0.01 },
  road: { fill: "Gray", bumps: 0, height: 0 },
  floor: { fill: "Brown", bumps: 0, height: 0 },
  snow: { fill: "White", bumps: 2, height: 0.012 },
};

/** The ground line across the canvas: its height in pixels at each column. A horizon is flat. */
export function groundLine(
  ground: Exclude<Ground, "none">,
  at: number,
  width: number,
  height: number,
  flat = false,
): number[] {
  const { bumps, height: bump } = GROUND_STYLES[ground];
  return Array.from({ length: width }, (_, x) => {
    const wave = flat ? 0 : Math.sin((x / width) * bumps * 2 * Math.PI) * bump;
    return Math.round((at + wave) * height);
  });
}
