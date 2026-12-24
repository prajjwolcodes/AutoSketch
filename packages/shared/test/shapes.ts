// The tracer's test images (docs/specs/09-image-fallback.md §10). Each shape is a formula for the
// distance to its edge, so the tests know where the edges really are. `draw-images.ts` writes them
// as PNG files into images/.
import type { Raster } from "../src/image/paper.ts";

/** Distance from a point to the shape's edge, below 0 inside. The image is 1 wide and 1 high. */
type Distance = (x: number, y: number) => number;
type Color = readonly [red: number, green: number, blue: number];
type Corner = readonly [x: number, y: number];

export type Shape = {
  /** The color behind it; null: see-through. */
  paper: Color | null;
  /** Drawn in this order, each over the ones before. */
  layers: readonly { distance: Distance; color: Color }[];
  /** The edges the lines should follow. Default: the edge of every layer. */
  edges?: readonly Distance[];
};

const WHITE: Color = [255, 255, 255];
const BLACK: Color = [0, 0, 0];
const RED: Color = [229, 57, 53];
const BLUE: Color = [30, 136, 229];

const circle =
  (cx: number, cy: number, radius: number): Distance =>
  (x, y) =>
    Math.hypot(x - cx, y - cy) - radius;

/** Everything within `width / 2` of the edge of `distance`. */
const band =
  (distance: Distance, width: number): Distance =>
  (x, y) =>
    Math.abs(distance(x, y)) - width / 2;

function polygon(corners: readonly Corner[]): Distance {
  return (x, y) => {
    let nearest = Infinity;
    let inside = false;
    corners.forEach(([bx, by], i) => {
      const [ax, ay] = corners.at(i - 1)!;
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      nearest = Math.min(nearest, Math.hypot(x - ax - t * dx, y - ay - t * dy));
      if (ay > y !== by > y && x < (dx * (y - ay)) / dy + ax) inside = !inside;
    });
    return inside ? -nearest : nearest;
  };
}

const rectangle = (left: number, top: number, right: number, bottom: number): Distance =>
  polygon([
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ]);

const star = polygon(
  Array.from({ length: 10 }, (_, i) => {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const radius = i % 2 === 0 ? 0.4 : 0.17;
    return [0.5 + radius * Math.cos(angle), 0.5 + radius * Math.sin(angle)] as const;
  }),
);

/** The usual heart curve, as a polygon with 80 corners. */
const heart = polygon(
  Array.from({ length: 80 }, (_, i) => {
    const t = (i / 80) * 2 * Math.PI;
    const up = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    return [0.5 + 0.023 * 16 * Math.sin(t) ** 3, 0.47 - 0.023 * up] as const;
  }),
);

const cross = polygon([
  [0.4, 0.12],
  [0.6, 0.12],
  [0.6, 0.4],
  [0.88, 0.4],
  [0.88, 0.6],
  [0.6, 0.6],
  [0.6, 0.88],
  [0.4, 0.88],
  [0.4, 0.6],
  [0.12, 0.6],
  [0.12, 0.4],
  [0.4, 0.4],
]);

/** By file name, without `.png`. */
export const SHAPES = {
  circle: { paper: WHITE, layers: [{ distance: circle(0.5, 0.5, 0.35), color: BLUE }] },
  square: { paper: WHITE, layers: [{ distance: rectangle(0.18, 0.18, 0.82, 0.82), color: RED }] },
  star: { paper: WHITE, layers: [{ distance: star, color: [251, 192, 45] }] },
  ring: {
    paper: WHITE,
    layers: [{ distance: band(circle(0.5, 0.5, 0.3), 0.12), color: [67, 160, 71] }],
  },
  cross: { paper: WHITE, layers: [{ distance: cross, color: [211, 47, 47] }] },
  "white-heart": { paper: [211, 47, 47], layers: [{ distance: heart, color: WHITE }] },
  // Nearly the same brightness (108 and 115 of 255): in grey there would be no edge between them.
  "two-colors": {
    paper: WHITE,
    layers: [
      { distance: rectangle(0.15, 0.25, 0.5, 0.75), color: RED },
      { distance: rectangle(0.5, 0.25, 0.85, 0.75), color: BLUE },
    ],
  },
  "light-ring": {
    paper: [33, 33, 33],
    layers: [{ distance: band(circle(0.5, 0.5, 0.3), 0.1), color: [255, 235, 59] }],
  },
  "two-dots": {
    paper: WHITE,
    layers: [
      { distance: circle(0.35, 0.5, 0.022), color: BLACK },
      { distance: circle(0.65, 0.5, 0.022), color: BLACK },
    ],
  },
  // One line is wanted along the middle of the black outline, not one on each side of it.
  outline: {
    paper: WHITE,
    layers: [{ distance: band(circle(0.5, 0.5, 0.35), 0.02), color: BLACK }],
    edges: [circle(0.5, 0.5, 0.35)],
  },
  "see-through": { paper: null, layers: [{ distance: circle(0.5, 0.5, 0.35), color: BLUE }] },
  "white-see-through": { paper: null, layers: [{ distance: star, color: WHITE }] },
  empty: { paper: WHITE, layers: [] },
} as const satisfies Record<string, Shape>;

export type ShapeName = keyof typeof SHAPES;
export const SHAPE_NAMES = Object.keys(SHAPES) as ShapeName[];

/** How far (x, y) is from the nearest edge that a line should follow. Infinite without any. */
export function distanceToEdge(shape: Shape, x: number, y: number): number {
  const edges = shape.edges ?? shape.layers.map(({ distance }) => distance);
  return Math.min(...edges.map((distance) => Math.abs(distance(x, y))));
}

/** The side of the PNG files, in px. */
export const IMAGE_SIDE = 480;

/** The shape as pixels, with soft edges as in any picture. */
export function drawShape({ paper, layers }: Shape, side = IMAGE_SIDE): Raster {
  const data = new Uint8ClampedArray(side * side * 4);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const [x, y] = [(column + 0.5) / side, (row + 0.5) / side];
      let color: readonly number[] = paper ?? BLACK;
      let alpha = paper === null ? 0 : 1;
      for (const layer of layers) {
        const cover = Math.max(0, Math.min(1, 0.5 - layer.distance(x, y) * side));
        const both = cover + alpha * (1 - cover);
        const before = color;
        if (both > 0) {
          color = layer.color.map(
            (value, i) => (value * cover + (before[i] ?? 0) * alpha * (1 - cover)) / both,
          );
        }
        alpha = both;
      }
      data.set([...color, alpha * 255], (row * side + column) * 4);
    }
  }
  return { width: side, height: side, data };
}
