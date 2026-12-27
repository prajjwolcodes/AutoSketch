// A small rich drawing for the tests (docs/specs/11-scene-recipes.md): a house with a red front under a
// sun, on grass. Composed by the real composer, so its steps are what the background sends.
import {
  composeScene,
  PART_BRUSH,
  type LibraryDrawing,
  type QDDrawing,
  type Recipe,
  type Scene,
  type SceneParts,
  type SceneRequest,
  type Stroke,
} from "@autosketch/shared";

const FRONT: Stroke = [
  [0, 255, 255, 0, 0],
  [0, 0, 255, 255, 0],
];
const DOOR: Stroke = [
  [100, 100, 155, 155],
  [250, 170, 170, 250],
];
const CIRCLE: Stroke = [
  Array.from({ length: 25 }, (_, i) => Math.round(128 + 100 * Math.cos((2 * Math.PI * i) / 24))),
  Array.from({ length: 25 }, (_, i) => Math.round(128 + 100 * Math.sin((2 * Math.PI * i) / 24))),
];

export const house = (id: string): QDDrawing => ({
  id,
  strokes: [FRONT, DOOR],
  width: 256,
  height: 256,
});
export const ball = (id: string): LibraryDrawing => ({ id, strokes: [CIRCLE] });

export const PARTS: SceneParts = {
  looks: { sun: { drawings: ["sun-1"], fills: [{ region: "largest", colour: "Yellow" }] } },
  drawings: { sun: [ball("sun-1")] },
};

/** For the drawings of "house" with these ids. */
export const houseRecipe = (drawings: string[], change: Partial<Recipe> = {}): Recipe => ({
  word: "house",
  subject: "house",
  drawings,
  fills: [{ region: "largest", colour: "Red" }],
  background: { colour: "Skyblue", ground: "grass" },
  props: [{ word: "sun", slot: "sky-right", scale: 1 }],
  details: [{ primitive: "dots", slot: "ground-left", scale: 1, line: "Yellow", pen: 10 }],
  ...change,
});

/** The house, in its scene, as the background composes it for this canvas. */
export function houseScene({ width, height, brush, alone }: SceneRequest): Scene {
  return composeScene(houseRecipe(["house-1"]), {
    width,
    height,
    brush,
    partBrush: PART_BRUSH,
    library: (word) => (word === "house" ? [house("house-1")] : (PARTS.drawings[word] ?? [])),
    parts: PARTS.looks,
    alone: alone === true,
  });
}
