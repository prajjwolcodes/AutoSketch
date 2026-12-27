// T11.6: a scene's steps made to fit the turn (docs/specs/11-scene-recipes.md §7).
import { describe, expect, it } from "vitest";
import type { Point } from "../drawing";
import { CHANGE_MS, planSchedule } from "../strokes/schedule";
import type { SceneStep } from "./compose";
import { outlineSteps, planScene } from "./plan";

const line = (y: number, points = 10): Point[] =>
  Array.from({ length: points }, (_, i) => ({ x: 10 + i * 20, y: y + (i % 2) * 40 }));
const step = (what: string, priority: number, change: Partial<SceneStep> = {}): SceneStep => ({
  layer: "context",
  what,
  priority,
  tool: "brush",
  colour: "Black",
  size: 4,
  points: line(100 + priority * 40),
  ...change,
});
const fill = (what: string, priority: number, colour: SceneStep["colour"]): SceneStep => ({
  layer: "fills",
  what,
  priority,
  tool: "fill",
  colour,
  points: [{ x: 5, y: 5 }],
});

const STEPS: SceneStep[] = [
  { ...fill("sky", 2, "Skyblue"), layer: "background" },
  step("cat", 0, { size: 10, layer: "subject" }),
  step("cat", 0, { size: 10, layer: "subject" }),
  fill("cat", 1, "Orange"),
  step("grass", 3, { colour: "Dark Green" }),
  step("sun", 4),
  fill("sun", 4, "Yellow"),
  step("rain", 5, { colour: "Seablue", layer: "details" }),
];
const at = (secondsLeft: number, speed: "fast" | "natural" = "fast") =>
  planScene(STEPS, { secondsLeft, speed, random: () => 0.5 });
const names = ({ steps }: ReturnType<typeof at>) =>
  steps.map(({ what, tool }) => `${what} ${tool}`);

describe("planScene", () => {
  it("with time enough: every step, in order, with its stroke", () => {
    const plan = at(80);
    expect(plan.steps).toEqual(STEPS);
    expect(plan.strokes).toEqual(STEPS.map(({ points }) => points));
    expect(plan.droppedStrokes).toBe(0);
  });

  it("counts the time for choosing a colour, a size or the fill tool, once for each change", () => {
    const plain = planSchedule(
      STEPS.map(({ points }) => points),
      { secondsLeft: 80, speed: "fast" },
    );
    // All but the cat's second line.
    expect(at(80).estimatedMs - plain.estimatedMs).toBe((STEPS.length - 1) * CHANGE_MS.fast[0]);
  });

  it("leaves out what surrounds the subject, the least important first, all of it at once", () => {
    const seen = new Set<string>();
    for (let ms = 8_000; ms > 0; ms -= 50) seen.add(names(at(ms / 1000)).join(", "));
    const all = STEPS.map(({ what, tool }) => `${what} ${tool}`);
    const [sky, cat, catToo, orange, grass, sun, yellow] = all;
    expect([...seen].slice(0, 5)).toEqual([
      all.join(", "),
      [sky, cat, catToo, orange, grass, sun, yellow].join(", "),
      [sky, cat, catToo, orange, grass].join(", "),
      [sky, cat, catToo, orange].join(", "),
      [cat, catToo, orange].join(", "),
    ]);
  });

  it("keeps the steps beside their strokes when lines are left out too", () => {
    for (let ms = 3_000; ms > 0; ms -= 50) {
      const { steps, strokes } = at(ms / 1000);
      expect(steps).toHaveLength(strokes.length);
      strokes.forEach((stroke, i) => expect(stroke[0]).toEqual(steps[i]!.points[0]));
    }
  });

  it("no time at all: nothing", () => {
    expect(at(0)).toMatchObject({ steps: [], strokes: [] });
  });
});

describe("outlineSteps", () => {
  it("is a plain drawing as steps: all of it the subject, in black", () => {
    const strokes = [line(10), line(200)];
    const steps = outlineSteps(strokes, 10);
    expect(steps.map(({ points }) => points)).toEqual(strokes);
    for (const { priority, tool, colour, size } of steps) {
      expect([priority, tool, colour, size]).toEqual([0, "brush", "Black", 10]);
    }
  });
});
