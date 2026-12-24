// The tracer (docs/specs/09-image-fallback.md §4) on images of ours whose edges are known exactly
// (shapes.ts), and on noise. The numbers are spec 09 §10's.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Point, Stroke } from "../src/drawing";
import { DETAIL_LEVELS, type ImageDetail } from "../src/image/levels";
import type { Raster } from "../src/image/paper";
import { traceImage } from "../src/image/trace";
import { seededRandom } from "../src/strokes/random";
import { distanceToSegment } from "../src/strokes/simplify";
import { readPng, smallCopy } from "./images";
import {
  distanceToEdge,
  drawShape,
  SHAPE_NAMES,
  SHAPES,
  type Shape,
  type ShapeName,
} from "./shapes";

// Drawing and tracing all of these takes a while, several times as long on battery power.
vi.setConfig({ testTimeout: 30_000 });

const DETAILS = ["low", "medium", "high"] as const;
const IMAGES = new Map(SHAPE_NAMES.map((name) => [name, readPng(name)]));

const copies = new Map<string, Raster>();
/** The image's small copy for the level, made once. */
function copyOf(name: ShapeName, detail: ImageDetail): Raster {
  const key = `${name} ${detail}`;
  const copy = copies.get(key) ?? smallCopy(IMAGES.get(name)!, detail);
  copies.set(key, copy);
  return copy;
}
const trace = (name: ShapeName, detail: ImageDetail = "medium") =>
  traceImage(copyOf(name, detail), detail);

const pointsOf = ([xs, ys]: Stroke): Point[] => xs.map((x, i) => ({ x, y: ys[i]! }));

/** An image of `side` px whose pixel (x, y) is `color(x, y)`, all solid. */
function image(
  width: number,
  height: number,
  color: (x: number, y: number) => readonly [number, number, number],
): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set([...color(x, y), 255], (y * width + x) * 4);
  }
  return { width, height, data };
}

/** Black lines of `size` px on white, each through its points. */
function linesOnWhite(side: number, size: number, ...lines: Point[][]): Raster {
  return image(side, side, (x, y) => {
    const near = lines.some((line) =>
      line.slice(1).some((b, i) => distanceToSegment({ x, y }, line[i]!, b) <= size / 2),
    );
    return near ? [0, 0, 0] : [255, 255, 255];
  });
}

/** The farthest any traced point is from an edge, and any part of an edge from a line: shares of the side. */
function offBy(shape: Shape, strokes: readonly Stroke[], side: number) {
  const lines = strokes.map(pointsOf);
  let point = 0;
  for (const { x, y } of lines.flat()) {
    point = Math.max(point, distanceToEdge(shape, (x + 0.5) / side, (y + 0.5) / side));
  }
  let edge = 0;
  const steps = 160;
  for (let row = 0; row < steps; row++) {
    for (let column = 0; column < steps; column++) {
      const [x, y] = [(column + 0.5) / steps, (row + 0.5) / steps];
      if (distanceToEdge(shape, x, y) > 0.004) continue;
      const here = { x: x * side - 0.5, y: y * side - 0.5 };
      const nearest = Math.min(
        ...lines.flatMap((line) =>
          line.slice(1).map((b, i) => distanceToSegment(here, line[i]!, b) / side),
        ),
      );
      edge = Math.max(edge, nearest);
    }
  }
  return { point, edge };
}

describe("the test images", () => {
  it("are what draw-images.ts draws from shapes.ts", () => {
    for (const name of SHAPE_NAMES) {
      const { width, height, data } = IMAGES.get(name)!;
      const drawn = drawShape(SHAPES[name]);
      expect([width, height], name).toEqual([drawn.width, drawn.height]);
      let different = 0;
      for (let i = 0; i < data.length; i++) {
        const seeThrough = data[i - (i % 4) + 3] === 0; // its color doesn't matter
        if (!seeThrough && Math.abs(data[i]! - drawn.data[i]!) > 1) different += 1;
      }
      expect(different, name).toBe(0);
    }
  });
});

describe("how many strokes", () => {
  it.each<[ShapeName, number]>([
    ["circle", 2],
    ["square", 2],
    ["two-colors", 4],
    ["star", 8],
    ["ring", 8],
    ["cross", 8],
    ["white-heart", 8],
    ["light-ring", 8],
    ["two-dots", 8],
    ["see-through", 2],
    ["white-see-through", 8],
  ])("%s: at least 1, at most %i", (name, most) => {
    const strokes = trace(name).length;
    expect(strokes).toBeGreaterThanOrEqual(1);
    expect(strokes).toBeLessThanOrEqual(most);
  });

  it("an empty image, one flat color and one see-through throughout: none", () => {
    for (const detail of DETAILS) {
      expect(trace("empty", detail)).toEqual([]);
      expect(
        traceImage(
          image(200, 100, () => [90, 20, 160]),
          detail,
        ),
      ).toEqual([]);
      const nothing = { width: 60, height: 80, data: new Uint8ClampedArray(60 * 80 * 4) };
      expect(traceImage(nothing, detail)).toEqual([]);
    }
  });

  it("a round shape is one stroke at every level, a ring two: no part is drawn twice", () => {
    for (const detail of DETAILS) {
      expect(trace("circle", detail), detail).toHaveLength(1);
      expect(trace("square", detail), detail).toHaveLength(1);
      expect(trace("ring", detail), detail).toHaveLength(2);
      expect(trace("light-ring", detail), detail).toHaveLength(2);
    }
  });

  it("a black outline gives one line along its middle, not one on each side", () => {
    for (const detail of DETAILS) expect(trace("outline", detail)).toHaveLength(1);
  });

  it("two dots: one stroke for each, in its place", () => {
    const { side } = DETAIL_LEVELS.medium;
    const middles = trace("two-dots").map((stroke) => {
      const points = pointsOf(stroke);
      const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length / side;
      return [mean(points.map((p) => p.x)), mean(points.map((p) => p.y))];
    });
    middles.sort(([a], [b]) => a! - b!);
    expect(middles).toHaveLength(2);
    for (const [i, x] of [0.35, 0.65].entries()) {
      expect(middles[i]![0]).toBeCloseTo(x, 1);
      expect(middles[i]![1]).toBeCloseTo(0.5, 1);
    }
  });

  it("low never gives more than medium, nor medium more than high", () => {
    for (const name of SHAPE_NAMES) {
      const [low, medium, high] = DETAILS.map((detail) => trace(name, detail).length);
      expect(low, name).toBeLessThanOrEqual(medium!);
      expect(medium, name).toBeLessThanOrEqual(high!);
    }
  });
});

describe("true to the shape", () => {
  it.each(SHAPE_NAMES.filter((name) => name !== "empty"))(
    "%s: no point farther from an edge than 3 of 100, and no part of an edge from a line",
    (name) => {
      const off = offBy(SHAPES[name], trace(name), DETAIL_LEVELS.medium.side);
      expect(off.point).toBeLessThanOrEqual(0.03);
      expect(off.edge).toBeLessThanOrEqual(0.03);
    },
  );

  it("the check itself sees a line beside the edge, and an edge without a line", () => {
    const shape = SHAPES.square;
    const corners = (inset: number): Stroke => [
      [inset, 1 - inset, 1 - inset, inset, inset].map((v) => v * 240 - 0.5),
      [inset, inset, 1 - inset, 1 - inset, inset].map((v) => v * 240 - 0.5),
    ];
    expect(offBy(shape, [corners(0.18)], 240).point).toBeLessThan(0.001);
    expect(offBy(shape, [corners(0.18)], 240).edge).toBeLessThan(0.005);
    expect(offBy(shape, [corners(0.13)], 240).point).toBeGreaterThan(0.03);
    const [xs, ys] = corners(0.18);
    expect(offBy(shape, [[xs.slice(0, 4), ys.slice(0, 4)]], 240).edge).toBeGreaterThan(0.03);
  });
});

describe("the background", () => {
  const { side } = DETAIL_LEVELS.medium;
  const inBox = (x: number, y: number) =>
    x > side * 0.3 && x < side * 0.7 && y > side * 0.3 && y < side * 0.7;
  /** Every point lies near the box's outline: nothing was drawn from the background. */
  function expectOnlyTheBox(strokes: readonly Stroke[]): void {
    expect(strokes.length).toBeGreaterThanOrEqual(1);
    expect(strokes.length).toBeLessThanOrEqual(2);
    for (const { x, y } of strokes.flatMap(pointsOf)) {
      const fromEdge = Math.min(
        ...[x, y].flatMap((v) => [Math.abs(v - side * 0.3), Math.abs(v - side * 0.7)]),
      );
      expect(fromEdge).toBeLessThanOrEqual(side * 0.03);
    }
  }

  it("a grainy one, as on paper or in a JPEG, draws nothing", () => {
    const random = seededRandom(3);
    const grain = () => 235 + Math.round(random() * 20);
    const grainy = image(side, side, (x, y) =>
      inBox(x, y) ? [40, 60, 90] : [grain(), grain(), grain()],
    );
    expectOnlyTheBox(traceImage(grainy, "medium"));
  });

  it("a slow gradient draws nothing either", () => {
    const gradient = image(side, side, (x, y) =>
      inBox(x, y) ? [40, 60, 90] : [255 - x / 8, 240, 230],
    );
    expectOnlyTheBox(traceImage(gradient, "medium"));
  });

  it("a dark one: the light drawing is traced, on its own side of the edge", () => {
    const dark = image(side, side, (x, y) => (inBox(x, y) ? [250, 240, 200] : [20, 24, 30]));
    const strokes = traceImage(dark, "medium");
    expectOnlyTheBox(strokes);
    const [xs] = strokes[0]!;
    expect(Math.min(...xs)).toBeGreaterThan(side * 0.3 - 1);
  });
});

describe("lines", () => {
  const SIDE = 240;
  const p = (x: number, y: number): Point => ({ x, y });

  it("go straight on where they cross", () => {
    const strokes = traceImage(
      linesOnWhite(SIDE, 4, [p(40, 40), p(200, 200)], [p(200, 40), p(40, 200)]),
      "medium",
    );
    expect(strokes).toHaveLength(2);
    for (const stroke of strokes) {
      const points = pointsOf(stroke);
      const [first, last] = [points[0]!, points.at(-1)!];
      expect(Math.abs(last.x - first.x)).toBeGreaterThan(140);
      expect(Math.abs(last.y - first.y)).toBeGreaterThan(140);
    }
  });

  it("short and thin ones too, whichever way they run", () => {
    // 36 of them, 5° apart, with soft edges as in a small copy.
    const lines = Array.from({ length: 36 }, (_, i) => {
      const [x, y] = [(i % 6) * 40 + 20.3, Math.floor(i / 6) * 40 + 20.7];
      const [dx, dy] = [Math.cos((i * Math.PI) / 36) * 12, Math.sin((i * Math.PI) / 36) * 12];
      return [
        { x: x - dx, y: y - dy },
        { x: x + dx, y: y + dy },
      ] as const;
    });
    const drawing = image(240, 240, (x, y) => {
      const nearest = Math.min(...lines.map(([a, b]) => distanceToSegment({ x, y }, a, b)));
      const grey = 255 * Math.min(1, Math.max(0, nearest - 1.3));
      return [grey, grey, grey];
    });
    const strokes = traceImage(drawing, "medium").map(pointsOf);
    expect(strokes).toHaveLength(36);
    for (const stroke of strokes) {
      const [first, last] = [stroke[0]!, stroke.at(-1)!];
      expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeGreaterThan(18); // no dot, no loop
    }
  });

  it("cut at a crossing are whole again", () => {
    const plus = linesOnWhite(SIDE, 4, [p(40, 120), p(200, 120)], [p(120, 40), p(120, 200)]);
    expect(traceImage(plus, "medium")).toHaveLength(2);
  });

  it("have no more points than they need", () => {
    const points = (a: Point, b: Point) => {
      const strokes = traceImage(linesOnWhite(SIDE, 3, [a, b]), "medium");
      expect(strokes).toHaveLength(1);
      return strokes[0]![0].length;
    };
    expect(points(p(30, 120), p(210, 120))).toBe(2);
    expect(points(p(30, 110), p(210, 135))).toBeLessThanOrEqual(4); // its pixel steps are smoothed out
  });

  it("close: a drawn loop ends where it starts", () => {
    for (const name of ["circle", "square", "outline"] as const) {
      const points = pointsOf(trace(name)[0]!);
      const [first, last] = [points[0]!, points.at(-1)!];
      expect(Math.hypot(first.x - last.x, first.y - last.y), name).toBeLessThan(1.5);
    }
  });

  it("are joined over a gap that is smaller than the level's, and not over a wider one", () => {
    const broken = (gap: number) =>
      linesOnWhite(
        SIDE,
        4,
        [p(30, 120), p(120 - gap / 2, 120)],
        [p(120 + gap / 2, 120), p(210, 120)],
      );
    // A line's ends are found a little inside it, so what counts is wider than the white between them.
    expect(traceImage(broken(5), "medium")).toHaveLength(1);
    expect(traceImage(broken(20), "medium")).toHaveLength(2);
  });

  it("run on to the line they stop just short of", () => {
    // A pale bar, y 58 to 61, and a dark stem from y 63 down. Its line is found from y 63.
    const strokes = traceImage(
      image(SIDE, SIDE, (x, y) => {
        if (y >= 58 && y < 62 && x > 30 && x < 210) return [190, 190, 190];
        return Math.abs(x - 120) <= 1 && y >= 63 && y < 200 ? [60, 60, 60] : [255, 255, 255];
      }),
      "medium",
    ).map(pointsOf);
    expect(strokes).toHaveLength(2);
    const tops = strokes.map((points) => Math.min(...points.map(({ y }) => y)));
    expect(Math.max(...tops)).toBeLessThanOrEqual(60);
  });

  it("shorter than the level's shortest go, except solid spots", () => {
    const shortest = SIDE * DETAIL_LEVELS.medium.shortest; // 12 px
    /** A line of 2 px, in this grey. Its ends are found 1 px inside it. */
    const line = (length: number, grey: number) =>
      image(SIDE, SIDE, (x, y) =>
        (y === 119 || y === 120) && x >= 100 && x < 100 + length
          ? [grey, grey, grey]
          : [255, 255, 255],
      );
    expect(traceImage(line(shortest + 4, 200), "medium")).toHaveLength(1);
    expect(traceImage(line(shortest, 200), "medium")).toEqual([]);
    const [spot, ...others] = traceImage(line(shortest / 2, 0), "medium").map(pointsOf);
    expect(others).toEqual([]);
    for (const { x, y } of spot!) expect([x >= 100 && x < 106, y]).toEqual([true, 119.5]);
  });

  it("come longest first", () => {
    const strokes = traceImage(
      linesOnWhite(
        SIDE,
        4,
        [p(40, 40), p(80, 40)],
        [p(30, 120), p(210, 120)],
        [p(40, 200), p(140, 200)],
      ),
      "medium",
    );
    const widths = strokes.map(([xs]) => Math.max(...xs) - Math.min(...xs));
    expect(widths).toHaveLength(3);
    expect(widths).toEqual([...widths].sort((a, b) => b - a));
  });
});

describe("two colors of the same brightness", () => {
  it("have an edge between them", () => {
    // In grey, both are 100.
    const [left, right] = [
      [200, 57, 60],
      [40, 130, 104],
    ] as const;
    const strokes = traceImage(
      image(240, 240, (x) => (x < 120 ? left : right)),
      "medium",
    );
    const across = strokes.flatMap(pointsOf).filter(({ x }) => Math.abs(x - 120) <= 5);
    const ys = across.map(({ y }) => y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(200);
  });
});

describe("noise", () => {
  const random = seededRandom(7);
  const noise = (side: number, colors: boolean) =>
    image(side, side, () => {
      if (colors) return [random() * 255, random() * 255, random() * 255];
      const grey = random() < 0.5 ? 0 : 255;
      return [grey, grey, grey];
    });

  it.each(DETAILS)("%s: never more lines and dots than the level allows", (detail) => {
    const { side, maxLines, maxDots, shortest } = DETAIL_LEVELS[detail];
    for (const colors of [true, false]) {
      const strokes = traceImage(noise(side, colors), detail);
      expect(strokes.length).toBeGreaterThan(maxLines / 2); // there is plenty to choose from
      expect(strokes.length).toBeLessThanOrEqual(maxLines + maxDots);
      const lines = strokes.slice(0, maxLines).map(pointsOf);
      for (const line of lines) {
        const length = line.slice(1).reduce((sum, b, i) => {
          return sum + Math.hypot(b.x - line[i]!.x, b.y - line[i]!.y);
        }, 0);
        expect(length).toBeGreaterThan(side * shortest * 0.5); // simplified since it was measured
      }
    }
  });

  it("320 px of it is done within 2 s", () => {
    const image = noise(320, true);
    const start = performance.now();
    traceImage(image, "high");
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});

describe("the same every time", () => {
  it("gives the same strokes twice, and leaves the image as it was", () => {
    for (const name of ["star", "white-heart", "white-see-through"] as const) {
      const raster = copyOf(name, "high");
      const before = Array.from(raster.data);
      const first = traceImage(raster, "high");
      expect(traceImage(raster, "high")).toEqual(first);
      expect(Array.from(raster.data)).toEqual(before);
    }
  });
});

describe("odd sizes", () => {
  it.each([
    [1, 1],
    [1, 200],
    [200, 1],
    [2, 2],
    [3, 128],
  ])("%i × %i px: no error, and every point inside", (width, height) => {
    const stripes = image(width, height, (x, y) => ((x + y) % 7 < 3 ? [0, 0, 0] : [255, 255, 255]));
    for (const { x, y } of traceImage(stripes, "medium").flatMap(pointsOf)) {
      expect(x).toBeGreaterThanOrEqual(-0.5);
      expect(x).toBeLessThanOrEqual(width - 0.5);
      expect(y).toBeGreaterThanOrEqual(-0.5);
      expect(y).toBeLessThanOrEqual(height - 0.5);
    }
  });
});

describe("the levels", () => {
  it("are spec 09 §4's table", () => {
    const spec = readFileSync(
      new URL("../../../docs/specs/09-image-fallback.md", import.meta.url),
      "utf8",
    );
    const rows = [
      ...spec.matchAll(
        /^\| \**(low|medium|high)\**(?: \(default\))? \| (\d+) px \| ([\d.]+) \/ ([\d.]+) \| ([\d.]+)% \| (\d+) \| (\d+) \| ([\d.]+)% \|$/gm,
      ),
    ];
    const percent = (text: string) => Number((Number(text) / 100).toFixed(4));
    expect(
      Object.fromEntries(
        rows.map(([, name, side, start, goOn, shortest, maxLines, maxDots, gap]) => [
          name,
          {
            side: Number(side),
            start: Number(start),
            goOn: Number(goOn),
            shortest: percent(shortest!),
            maxLines: Number(maxLines),
            maxDots: Number(maxDots),
            gap: percent(gap!),
          },
        ]),
      ),
    ).toEqual(DETAIL_LEVELS);
  });
});
