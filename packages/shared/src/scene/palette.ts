// skribbl.io's palette (docs/specs/02-skribbl-integration.md §6b): the only colours a recipe may name.

/** Red, green, blue, 0–255. */
export type Rgb = readonly [number, number, number];

/** The toolbar's 26 colours in the game's own order, by the names its tooltips show. */
export const COLOURS = {
  White: [255, 255, 255],
  Black: [0, 0, 0],
  "Light Gray": [193, 193, 193],
  Gray: [80, 80, 80],
  Red: [239, 19, 11],
  "Dark Red": [116, 11, 7],
  Orange: [255, 113, 0],
  "Dark Orange": [194, 56, 0],
  Yellow: [255, 228, 0],
  "Dark Yellow": [232, 162, 0],
  Green: [0, 204, 0],
  "Dark Green": [0, 70, 25],
  Mint: [0, 255, 145],
  "Dark Mint": [0, 120, 93],
  Skyblue: [0, 178, 255],
  "Dark Skyblue": [0, 86, 158],
  Seablue: [35, 31, 211],
  "Dark Seablue": [14, 8, 101],
  Purple: [163, 0, 186],
  "Dark Purple": [85, 0, 105],
  Pink: [223, 105, 167],
  "Dark Pink": [135, 53, 84],
  Beige: [255, 172, 142],
  "Dark Beige": [204, 119, 77],
  Brown: [160, 82, 45],
  "Dark Brown": [99, 48, 13],
} as const satisfies Record<string, Rgb>;

export type ColourName = keyof typeof COLOURS;

export const COLOUR_NAMES = /* @__PURE__ */ Object.keys(COLOURS) as ColourName[];

export function isColourName(value: unknown): value is ColourName {
  return typeof value === "string" && Object.hasOwn(COLOURS, value);
}
