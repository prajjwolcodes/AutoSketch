import { describe, expect, it } from "vitest";
import type { Point, Stroke } from "../drawing";
import { fitStrokes } from "../strokes/fit";
import {
  closedAreas,
  composeScene,
  mayFill,
  outlineOf,
  whyUnsafe,
  type ComposeOptions,
  type LibraryDrawing,
  type SceneStep,
} from "./compose";
import { blankCanvas, drawStroke, fillArea, paintArea } from "./game-canvas";
import { COLOURS, type ColourName } from "./palette";
import type { Recipe } from "./recipe";

const rect = (x: number, y: number, w: number, h: number): Stroke => [
  [x, x + w, x + w, x, x],
  [y, y, y + h, y + h, y],
];
const drawing = (id: string, ...strokes: Stroke[]): LibraryDrawing => ({ id, strokes });

const LIBRARY: Record<string, LibraryDrawing[]> = {
  box: [drawing("box", rect(0, 0, 200, 200))],
  // A roof's box on a wall's, as two closed areas: the wall is the larger.
  house: [drawing("house", rect(0, 0, 200, 60), rect(0, 60, 200, 140))],
  // The left side is missing.
  open: [
    drawing("open", [
      [0, 200, 200, 0],
      [0, 0, 200, 200],
    ]),
  ],
  // No foot: only the ground's line closes it.
  arch: [
    drawing("arch", [
      [0, 0, 100, 100],
      [200, 0, 0, 200],
    ]),
  ],
  ball: [drawing("ball", rect(0, 0, 100, 100))],
  mixed: [
    drawing("open-one", [
      [0, 100, 100],
      [0, 0, 100],
    ]),
    drawing("closed-one", rect(0, 0, 100, 100)),
    drawing("closed-two", rect(0, 0, 100, 50)),
  ],
};

const compose = (recipe: Recipe, options: Partial<ComposeOptions> = {}) =>
  composeScene(recipe, {
    width: 800,
    height: 600,
    brush: 10,
    partBrush: 4,
    library: (word) => LIBRARY[word] ?? [],
    ...options,
  });
type Scene = ReturnType<typeof compose>;

const at = ({ canvas }: Scene, x: number, y: number) => {
  const i = (y * canvas.width + x) * 4;
  const rgb = String([...canvas.data.slice(i, i + 3)]);
  return Object.entries(COLOURS).find(([, colour]) => String(colour) === rgb)?.[0];
};
const names = (scene: Scene) => [
  ...new Set(scene.steps.map(({ layer, what, tool }) => `${layer} ${what} ${tool}`)),
];
const boxOf = (scene: Scene, what: string) => {
  const points = scene.steps
    .filter((step) => step.what === what && step.tool === "brush")
    .flatMap((step) => step.points);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
};
const middleOf = (scene: Scene, what: string): Point => {
  const { left, right, top, bottom } = boxOf(scene, what);
  return { x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) };
};
const share = (colour: ColourName, scene: Scene) => {
  let count = 0;
  for (let y = 0; y < 600; y += 5) {
    for (let x = 0; x < 800; x += 5) if (at(scene, x, y) === colour) count += 1;
  }
  return count / (160 * 120);
};

describe("the order of a scene", () => {
  const scene = compose({
    word: "box",
    subject: "box",
    fills: [{ region: "largest", colour: "Red" }],
    background: { colour: "Skyblue", ground: "grass", horizon: "water" },
    props: [
      {
        word: "ball",
        slot: "sky-left",
        scale: 1,
        fills: [{ region: "largest", colour: "Yellow" }],
      },
      { word: "ball", slot: "ground-right", scale: 1 },
    ],
    details: [{ primitive: "sparkle", slot: "around", count: 2, scale: 1 }],
  });

  it("is background colour, subject, its fills, ground, props, horizon, details", () => {
    expect(names(scene)).toEqual([
      "background background fill",
      "subject box brush",
      "fills box fill",
      "context grass brush",
      "context grass fill",
      "context ball brush",
      "context ball fill",
      "context water brush",
      "context water fill",
      "details sparkle brush",
    ]);
    expect(scene.skipped).toEqual([]);
    expect(scene.missing).toEqual([]);
    expect(scene.drawing).toBe("box");
  });

  it("numbers what is left out first highest: the subject 0, its fills 1, then all else in order", () => {
    const priorities = scene.steps.map(({ what, priority }) => `${what} ${priority}`);
    expect([...new Set(priorities)]).toEqual([
      "background 2",
      "box 0",
      "box 1",
      "grass 3",
      "ball 4",
      "ball 5",
      "water 6",
      "sparkle 7",
    ]);
  });

  it("colours what it says", () => {
    const middle = middleOf(scene, "box");
    expect(at(scene, middle.x, middle.y)).toBe("Red");
    expect(at(scene, 5, 5)).toBe("Skyblue");
    expect(at(scene, 5, 590)).toBe("Green");
    expect(at(scene, 5, 420)).toBe("Seablue");
  });

  it("presses the background's colour once, on the blank canvas", () => {
    expect(scene.steps[0]).toMatchObject({ tool: "fill", colour: "Skyblue" });
    expect(scene.steps.filter(({ layer }) => layer === "background")).toHaveLength(1);
  });

  it("gives the picture that its steps leave, pressed one after the other", () => {
    const canvas = blankCanvas(800, 600);
    for (const { tool, colour, size, points } of scene.steps) {
      if (tool === "brush") drawStroke(canvas, points, size!, COLOURS[colour]);
      else paintArea(canvas, fillArea(canvas, points[0]!, COLOURS[colour])!, COLOURS[colour]);
    }
    expect(canvas.data.every((value, i) => value === scene.canvas.data[i])).toBe(true);
  });

  it("gives every step one point for a fill, a size for the brush, and points on the canvas", () => {
    for (const { tool, size, points } of scene.steps) {
      if (tool === "fill") expect(points).toHaveLength(1);
      else expect([4, 10]).toContain(size);
      for (const { x, y } of points) {
        expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
        expect(x >= 0 && x < 800 && y >= 0 && y < 600).toBe(true);
      }
    }
  });
});

describe("fills", () => {
  it("names areas by size and by place", () => {
    const scene = compose({
      word: "house",
      subject: "house",
      fills: [
        { region: "2nd", colour: "Red" },
        { region: { x: 0.5, y: 0.7 }, colour: "Beige" },
      ],
    });
    const { x } = middleOf(scene, "house");
    const { top, bottom } = boxOf(scene, "house");
    expect(at(scene, x, top + 30)).toBe("Red");
    expect(at(scene, x, bottom - 30)).toBe("Beige");
    expect(scene.skipped).toEqual([]);
  });

  it("fills with `rest` every area not filled yet, and only those", () => {
    const scene = compose({
      word: "house",
      subject: "house",
      fills: [
        { region: "largest", colour: "Beige" },
        { region: "rest", colour: "Red" },
        { region: "rest", colour: "Blue" as ColourName },
      ],
    });
    expect(scene.steps.filter(({ tool }) => tool === "fill").map(({ colour }) => colour)).toEqual([
      "Beige",
      "Red",
    ]);
  });

  it("skips a fill where the outline is open, and says so", () => {
    const fills = [{ region: "largest", colour: "Red" } as const];
    const scene = compose({ word: "open", subject: "open", fills });
    expect(scene.steps.some(({ tool }) => tool === "fill")).toBe(false);
    expect(scene.skipped).toEqual([
      { what: "open", region: "largest", colour: "Red", why: "no closed area there" },
    ]);
  });

  it("takes the closed area near a spot that is just outside it", () => {
    const scene = compose({
      word: "box",
      subject: "box",
      fills: [{ region: { x: -0.08, y: 0.5 }, colour: "Red" }],
    });
    expect(scene.skipped).toEqual([]);
    const { left, right, top, bottom } = boxOf(scene, "box");
    expect(at(scene, Math.round((left + right) / 2), Math.round((top + bottom) / 2))).toBe("Red");
  });

  it("skips a spot with no closed area near it", () => {
    const fills = [{ region: { x: 1.4, y: 0.5 }, colour: "Red" } as const];
    expect(compose({ word: "box", subject: "box", fills }).skipped).toMatchObject([
      { region: "at 1.4, 0.5", why: "no closed area there" },
    ]);
  });

  it("fills the largest subject there can be, and skips what covers more", () => {
    const fills = [{ region: "largest", colour: "Red" } as const];
    expect(compose({ word: "box", subject: "box", fills }).skipped).toEqual([]);
    const props = [{ word: "box", slot: "main", scale: 1.1, fills } as const];
    const scene = compose({ word: "square", props });
    expect(scene.skipped).toEqual([
      { what: "box", region: "largest", colour: "Red", why: "it would cover 51% of the canvas" },
    ]);
    expect(share("Red", scene)).toBe(0);
  });

  it("is safe only away from the edge and up to 45% of the canvas", () => {
    const area = { area: 450, touchesEdge: false, minY: 0 };
    expect(whyUnsafe(area, 1000)).toBeNull();
    expect(whyUnsafe({ ...area, area: 451 }, 1000)).toMatch(/cover 45%/);
    expect(whyUnsafe({ ...area, area: 1, touchesEdge: true }, 1000)).toMatch(/edge/);
  });

  it("lets the ground reach the edge and be large, but not rise above its line", () => {
    const ground = { area: 900, touchesEdge: true, minY: 480 };
    expect(whyUnsafe(ground, 1000, 480)).toBeNull();
    expect(whyUnsafe({ ...ground, minY: 479 }, 1000, 480)).toMatch(/past its line/);
  });

  it("waits for the ground's line where only that closes the outline", () => {
    const fills = [{ region: "largest", colour: "Gray" } as const];
    const scene = compose({
      word: "arch",
      subject: "arch",
      fills,
      background: { colour: "Skyblue", ground: "grass" },
    });
    const { x, y } = middleOf(scene, "arch");
    expect(at(scene, x, y)).toBe("Gray");
    expect(at(scene, 5, 5), "nothing ran out").toBe("Skyblue");
    expect(scene.skipped).toEqual([]);
    expect(names(scene).slice(-2)).toEqual(["context grass fill", "fills arch fill"]);
    const floating = compose({ word: "arch", subject: "arch", fills });
    expect(floating.skipped).toMatchObject([{ what: "arch", why: "no closed area there" }]);
  });

  it("closes a foot with the grass wherever it stands on the waves", () => {
    for (const slot of ["ground-left", "ground-right"] as const) {
      for (const scale of [0.3, 0.6, 0.8, 1, 1.2, 1.5, 2]) {
        const scene = compose({
          word: "ball",
          background: { colour: "Skyblue", ground: "grass" },
          props: [
            { word: "ball", slot: "sky-left", scale: 0.5 },
            { word: "arch", slot, scale, fills: [{ region: "largest", colour: "Red" }] },
          ],
        });
        expect(scene.skipped, `${slot} ${scale}`).toEqual([]);
        const { x, y } = middleOf(scene, "arch");
        expect(at(scene, Math.round(x), Math.round(y)), `${slot} ${scale}`).toBe("Red");
      }
    }
  });

  it("takes a hull in the water for one area, not for two cut by the waterline", () => {
    const scene = compose({
      word: "boat",
      subject: "box",
      fills: [
        { region: "largest", colour: "Brown" },
        { region: "rest", colour: "White" },
      ],
      background: { colour: "Skyblue", ground: "water" },
    });
    expect(scene.skipped).toEqual([]);
    const { left, right, top, bottom } = boxOf(scene, "box");
    for (const y of [top + 20, bottom - 12]) {
      expect(at(scene, Math.round((left + right) / 2), y)).toBe("Brown");
    }
  });

  it("draws the outline in the recipe's line colour", () => {
    const scene = compose({ word: "box", subject: "box", line: "Yellow" });
    expect(at(scene, boxOf(scene, "box").left, middleOf(scene, "box").y)).toBe("Yellow");
  });
});

describe("mayFill: a fill on the canvas as it is now", () => {
  const recipe: Recipe = {
    word: "house",
    subject: "house",
    fills: [{ region: "largest", colour: "Beige" }],
    background: { colour: "Skyblue", ground: "grass" },
    props: [
      {
        word: "ball",
        slot: "sky-right",
        scale: 1,
        fills: [{ region: "largest", colour: "Yellow" }],
      },
    ],
  };
  const scene = compose(recipe);
  const isFill = (step: SceneStep) => step.tool === "fill";
  const indexOf = (what: string) =>
    scene.steps.findIndex((step) => isFill(step) && step.what === what);
  /** The canvas after the steps before `end`, without those that `leftOut` says. */
  function canvasBefore(end: number, leftOut: (step: SceneStep) => boolean = () => false) {
    const canvas = blankCanvas(800, 600);
    for (const step of scene.steps.slice(0, end)) {
      if (leftOut(step)) continue;
      const colour = COLOURS[step.colour];
      if (step.tool === "brush") drawStroke(canvas, step.points, step.size ?? 10, colour);
      else paintArea(canvas, fillArea(canvas, step.points[0]!, colour)!, colour);
    }
    return canvas;
  }
  /** The upper left corner of the wall, the outline's second stroke. */
  const wall = scene.steps.filter(({ layer }) => layer === "subject")[1]!.points[0]!;

  it("yes for every fill of a scene that went as composed", () => {
    const fills = scene.steps.flatMap((step, i) => (isFill(step) ? [i] : []));
    expect(fills.length).toBeGreaterThanOrEqual(4); // the sky, the wall, the ball, the grass
    for (const i of fills) {
      expect(mayFill(canvasBefore(i), scene.steps[i]!), scene.steps[i]!.what).toBe(true);
    }
  });

  it("no, if the outline has a gap that the composer's hadn't", () => {
    const i = scene.steps.findIndex((step) => step.layer === "fills");
    const canvas = canvasBefore(i);
    const below = { x: wall.x, y: wall.y + 60 };
    drawStroke(canvas, [below], 20, COLOURS.Skyblue);
    expect(mayFill(canvas, scene.steps[i]!)).toBe(false);
  });

  it("no, if a line is there now: it would be coloured itself", () => {
    const i = scene.steps.findIndex((step) => step.layer === "fills");
    const canvas = canvasBefore(i);
    drawStroke(canvas, scene.steps[i]!.points, 4, COLOURS.Black);
    expect(mayFill(canvas, scene.steps[i]!)).toBe(false);
    // Nor on another colour than the one that the scene has there.
    const green = canvasBefore(i);
    paintArea(green, fillArea(green, scene.steps[i]!.points[0]!, COLOURS.Green)!, COLOURS.Green);
    expect(mayFill(green, scene.steps[i]!)).toBe(false);
  });

  it("yes on white, if only the background's colour was left out", () => {
    const i = scene.steps.findIndex((step) => step.layer === "fills");
    expect(scene.steps[i]!.over).toBe("Skyblue");
    expect(
      mayFill(
        canvasBefore(i, ({ layer }) => layer === "background"),
        scene.steps[i]!,
      ),
    ).toBe(true);
  });

  it("the background's colour: only on a wholly blank canvas", () => {
    const [sky] = scene.steps;
    expect(sky).toMatchObject({ layer: "background", tool: "fill" });
    expect(mayFill(blankCanvas(800, 600), sky!)).toBe(true);
    const dotted = blankCanvas(800, 600);
    drawStroke(dotted, [{ x: 790, y: 590 }], 4, COLOURS.Black);
    expect(mayFill(dotted, sky!)).toBe(false);
    const red = blankCanvas(800, 600);
    paintArea(red, fillArea(red, { x: 0, y: 0 }, COLOURS.Red)!, COLOURS.Red);
    expect(mayFill(red, sky!)).toBe(false);
  });

  it("the ground: no, if it would run up past its line", () => {
    const i = indexOf("grass");
    expect(scene.steps[i]!.lowestTop).toBeGreaterThan(0);
    const canvas = canvasBefore(i, (step) => step.what === "grass" && step.tool === "brush");
    expect(mayFill(canvas, scene.steps[i]!)).toBe(false);
  });

  it("no, where there is nothing to do, or no place to press", () => {
    const i = scene.steps.findIndex((step) => step.layer === "fills");
    expect(mayFill(canvasBefore(i + 1), scene.steps[i]!)).toBe(false);
    expect(mayFill(canvasBefore(i), { ...scene.steps[i]!, points: [] })).toBe(false);
    expect(mayFill(blankCanvas(100, 100), scene.steps[i]!)).toBe(false); // off this canvas
  });

  it("isn't misled by a browser that changes pixels a little when they are read (Brave)", () => {
    const i = scene.steps.findIndex((step) => step.layer === "fills");
    const canvas = canvasBefore(i);
    canvas.data.forEach((value, at) => {
      if (at % 4 !== 3 && at % 7 === 0) canvas.data[at] = value === 0 ? 1 : value - 1;
    });
    expect(mayFill(canvas, scene.steps[i]!)).toBe(true);
  });
});

describe("alone: for half of a Combination turn (§10)", () => {
  const recipe: Recipe = {
    word: "house",
    subject: "house",
    fills: [{ region: "largest", colour: "Beige" }],
    background: { colour: "Skyblue", ground: "grass", horizon: "grass" },
    props: [{ word: "ball", slot: "sky-right", scale: 1 }],
    details: [{ primitive: "dots", slot: "on-subject", scale: 1 }],
  };
  const half = compose(recipe, { width: 400, alone: true });

  it("is the subject and its fills, where fitStrokes puts the outline", () => {
    expect(names(half)).toEqual(["subject house brush", "fills house fill"]);
    const outline = half.steps.filter(({ tool }) => tool === "brush").map(({ points }) => points);
    // To the pixel, but for the right and lower edge, which stay inside the box.
    const fitted = fitStrokes(LIBRARY.house![0]!, 400, 600);
    expect(outline.map((stroke) => stroke.length)).toEqual(fitted.map((stroke) => stroke.length));
    outline.flat().forEach(({ x, y }, i) => {
      const point = fitted.flat()[i]!;
      expect(Math.abs(x - point.x) + Math.abs(y - point.y)).toBeLessThanOrEqual(2);
    });
  });

  it("has nothing for a scene without a subject", () => {
    const { steps, drawing: used } = compose({ ...recipe, subject: undefined }, { alone: true });
    expect(steps).toEqual([]);
    expect(used).toBeNull();
  });
});

describe("closedAreas", () => {
  const corners = (x: number, y: number, width: number, height = width): Point[] => [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y },
  ];

  it("gives the areas worth a press, largest first: none that is open, thin or tiny", () => {
    const strokes = [
      corners(0, 0, 40),
      corners(50, 0, 80),
      corners(0, 90, 100, 7), // thin
      corners(140, 0, 10), // tiny
      [
        { x: 0, y: 110 },
        { x: 40, y: 110 },
        { x: 40, y: 130 },
      ],
    ];
    const outline = outlineOf(strokes, { x: 0, y: 0, width: 151, height: 131 }, 4, null);
    const areas = closedAreas(outline).map((place) => outline.regions[place]!.minX + outline.x);
    expect(areas).toEqual([52, 2]);
  });
});

describe("the ground", () => {
  const box = { word: "box", subject: "box" };

  it("stops at the subject instead of crossing it, and fills both sides", () => {
    const scene = compose({ ...box, background: { colour: "Skyblue", ground: "water" } });
    const { left, right } = boxOf(scene, "box");
    const lines = scene.steps.filter(({ what, tool }) => what === "water" && tool === "brush");
    expect(lines).toHaveLength(2);
    for (const { x } of lines.flatMap(({ points }) => points)) {
      expect(x <= left || x >= right).toBe(true);
    }
    expect(at(scene, 5, 595)).toBe("Seablue");
    expect(at(scene, 795, 595)).toBe("Seablue");
    const middle = middleOf(scene, "box");
    expect(at(scene, middle.x, middle.y), "the subject stays empty").toBe("Skyblue");
  });

  it("doesn't run up through a subject without a foot", () => {
    // Its sides reach below the line, so the line goes on between them.
    const scene = compose({
      word: "arch",
      subject: "arch",
      background: { colour: "Skyblue", ground: "water" },
    });
    const { x } = middleOf(scene, "arch");
    expect(at(scene, x, 440)).toBe("Skyblue");
    expect(at(scene, x, 500)).toBe("Seablue");
    expect(share("Seablue", scene)).toBeCloseTo(0.2, 1);
    expect(scene.skipped).toEqual([]);
  });

  it("draws a road's middle line", () => {
    const scene = compose({ ...box, background: { colour: "Skyblue", ground: "road" } });
    const white = scene.steps.filter(({ colour, tool }) => colour === "White" && tool === "brush");
    expect(white).toHaveLength(5);
    expect(at(scene, white[0]!.points[0]!.x + 10, white[0]!.points[0]!.y)).toBe("White");
  });

  it("is left out without one", () => {
    const scene = compose({ ...box, background: { colour: "Skyblue", ground: "none" } });
    expect(names(scene)).toEqual(["background background fill", "subject box brush"]);
  });

  it("presses nothing for a white background", () => {
    expect(names(compose({ ...box, background: { colour: "White" } }))).toEqual([
      "subject box brush",
    ]);
  });
});

describe("which drawing", () => {
  const fills = [{ region: "largest", colour: "Red" } as const];

  it("is the first whose fills all find an area", () => {
    expect(compose({ word: "mixed", subject: "mixed", fills }).drawing).toBe("closed-one");
    expect(compose({ word: "mixed", subject: "mixed" }).drawing).toBe("open-one");
  });

  it("follows the recipe's own order of preference", () => {
    const drawings = ["gone", "closed-two", "closed-one"];
    expect(compose({ word: "mixed", subject: "mixed", fills, drawings }).drawing).toBe(
      "closed-two",
    );
  });

  it("is never one that the recipe doesn't name: that can be a picture of something else", () => {
    const scene = compose({ word: "mixed", subject: "mixed", fills, drawings: ["gone"] });
    expect(scene.drawing).toBeNull();
    expect(scene.missing).toEqual(["mixed: no drawing"]);
    expect(scene.steps).toEqual([]);
    const box = compose({
      word: "box",
      subject: "box",
      props: [{ word: "mixed", slot: "sky-left", scale: 1, drawings: ["gone"] }],
    });
    expect(box.missing).toEqual(["mixed: no drawing"]);
  });

  it("is none for a word without drawings, and the scene goes on without it", () => {
    const scene = compose({
      word: "ufo",
      subject: "ufo",
      background: { colour: "Skyblue", ground: "grass" },
    });
    expect(scene.drawing).toBeNull();
    expect(scene.missing).toEqual(["ufo: no drawing"]);
    expect(at(scene, 5, 590)).toBe("Green");
  });

  it("takes a usual prop's drawing and colours from the parts book, unless the recipe says", () => {
    const parts = {
      mixed: { drawings: ["closed-two"], fills: [{ region: "largest", colour: "Pink" } as const] },
    };
    const prop = { word: "mixed", slot: "sky-left", scale: 1 } as const;
    const usual = compose({ word: "box", subject: "box", props: [prop] }, { parts });
    expect(share("Pink", usual)).toBeGreaterThan(0);
    const own = compose({ word: "box", subject: "box", props: [{ ...prop, fills }] }, { parts });
    expect(share("Pink", own)).toBe(0);
    expect(share("Red", own)).toBeGreaterThan(0);
    const other = compose(
      { word: "box", subject: "box", props: [{ ...prop, drawings: ["open-one"] }] },
      { parts },
    );
    expect(share("Pink", other), "the usual colours are for the usual drawing").toBe(0);
    expect(other.skipped).toEqual([]);
  });
});

describe("parts", () => {
  const box: Recipe = {
    word: "box",
    subject: "box",
    fills: [{ region: "largest", colour: "Red" }],
  };

  it("makes the first prop the subject where there is none", () => {
    const scene = compose({
      word: "summer",
      background: { colour: "Skyblue", ground: "sand" },
      props: [
        { word: "ball", slot: "main", scale: 0.5, fills: [{ region: "largest", colour: "Red" }] },
        { word: "box", slot: "sky-right", scale: 1 },
      ],
    });
    expect(scene.steps.filter(({ priority }) => priority === 0).map(({ what }) => what)).toEqual([
      "ball",
    ]);
    expect(scene.drawing).toBe("ball");
    expect(names(scene).slice(0, 3)).toEqual([
      "background background fill",
      "subject ball brush",
      "fills ball fill",
    ]);
    expect(names(scene)).toContain("context box brush");
  });

  it("draws a part that would run into the subject smaller, down to half its size", () => {
    const wide = (scale: number) =>
      compose({ ...box, props: [{ word: "ball", slot: "sky-left", scale }] });
    const width = (scene: Scene) => boxOf(scene, "ball").right - boxOf(scene, "ball").left;
    expect(width(wide(1))).toBeCloseTo(131, -1);
    expect(boxOf(wide(2), "ball").right).toBeLessThan(boxOf(wide(2), "box").left);
    expect(width(wide(2))).toBeGreaterThanOrEqual(width(wide(1)));
  });

  it("puts a part on the subject where it says, sized by the subject", () => {
    const scene = compose({
      ...box,
      details: [{ word: "ball", slot: "on-subject", at: { x: 0.25, y: 0.75 }, scale: 0.4 }],
    });
    const outer = boxOf(scene, "box");
    const inner = boxOf(scene, "ball");
    const side = outer.right - outer.left;
    expect(middleOf(scene, "ball").x).toBeCloseTo(outer.left + side / 4, -1);
    expect(middleOf(scene, "ball").y).toBeCloseTo(outer.top + (side * 3) / 4, -1);
    expect((inner.right - inner.left) / side).toBeCloseTo(0.4, 1);
  });

  it("stands a part on top of the subject, and says so if there is no room", () => {
    const top = { word: "ball", slot: "top", scale: 0.3 } as const;
    const scene = compose({
      ...box,
      props: [top],
      background: { colour: "Mint", ground: "grass" },
    });
    const gap = boxOf(scene, "box").top - boxOf(scene, "ball").bottom;
    expect(Math.abs(gap)).toBeLessThanOrEqual(6);
    expect(boxOf(scene, "ball").top).toBeGreaterThanOrEqual(0);
    const small = compose({ ...box, props: [top] }, { width: 120, height: 80 });
    expect(small.missing).toEqual(["ball: no room on top"]);
  });

  it("scatters copies in the open background, apart, and the same way for the same seed", () => {
    const recipe: Recipe = {
      ...box,
      background: { colour: "Dark Seablue", ground: "grass" },
      details: [{ primitive: "sparkle", slot: "around", count: 6, scale: 1 }],
    };
    // A small canvas: three scenes are composed here.
    const small = { width: 400, height: 300 };
    const scene = compose(recipe, small);
    expect(scene.missing).toEqual([]);
    const outer = boxOf(scene, "box");
    const points = scene.steps.filter(({ what }) => what === "sparkle").flatMap((s) => s.points);
    expect(points).toHaveLength(6 * 4 * 2);
    for (const { x, y } of points) {
      expect(x < outer.left || x > outer.right || y < outer.top).toBe(true);
      expect(y).toBeLessThan(240);
    }
    expect(compose(recipe, small).steps).toEqual(scene.steps);
    expect(compose(recipe, { ...small, seed: 2 }).steps).not.toEqual(scene.steps);
  });

  it("puts waves on the water, and dots on the subject's first colour", () => {
    const scene = compose({
      ...box,
      background: { colour: "Skyblue", ground: "water" },
      details: [
        { primitive: "waves", slot: "around", count: 3, scale: 1 },
        { primitive: "dots", slot: "on-subject", count: 5, scale: 1, line: "Yellow" },
      ],
    });
    expect(boxOf(scene, "waves").top).toBeGreaterThan(480);
    const [outer, dots] = [boxOf(scene, "box"), boxOf(scene, "dots")];
    expect(dots.left).toBeGreaterThan(outer.left);
    expect(dots.right).toBeLessThan(outer.right);
    expect(dots.bottom).toBeLessThan(outer.bottom);
    expect(
      at(scene, dots.left, scene.steps.find((s) => s.points[0]?.x === dots.left)!.points[0]!.y),
    ).toBe("Yellow");
    expect(scene.missing).toEqual([]);
  });

  it("says how many copies found room", () => {
    const scene = compose({
      ...box,
      details: [{ word: "ball", slot: "around", count: 40, scale: 0.8 }],
    });
    expect(scene.missing[0]).toMatch(/^ball: room for \d+ of 40$/);
    const balls = scene.steps.filter(({ what }) => what === "ball").map(({ points }) => points[0]!);
    expect(balls.length).toBeGreaterThan(3);
    const width = scene.steps.at(-1)!.points[1]!.x - balls.at(-1)!.x;
    balls.forEach((one, i) => {
      for (const other of balls.slice(i + 1)) {
        const apart = Math.max(Math.abs(one.x - other.x), Math.abs(one.y - other.y));
        expect(apart).toBeGreaterThan(width);
      }
    });
    const none = compose({
      ...box,
      fills: [],
      details: [{ primitive: "dots", slot: "on-subject", count: 2, scale: 1 }],
    });
    expect(none.missing).toEqual(["dots: room for 0 of 2"]);
  });

  it("names a part without a drawing", () => {
    const scene = compose({ ...box, props: [{ word: "ufo", slot: "sky-left", scale: 1 }] });
    expect(scene.missing).toEqual(["ufo: no drawing"]);
  });
});
