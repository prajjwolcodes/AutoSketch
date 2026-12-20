import { describe, expect, it, vi } from "vitest";
import type { Point } from "../drawing";
import { seededRandom } from "./random";
import {
  DEFAULT_OVERHEAD_MS,
  MIN_MOVE_GAP_MS,
  planSchedule,
  RDP_EPSILONS,
  type DrawPlan,
} from "./schedule";
import { rdpSimplify } from "./simplify";

/** A horizontal stroke of `n` points, `step` px apart, starting at (x, y). */
function line(n: number, { x = 100, y = 300, step = 2 } = {}): Point[] {
  return Array.from({ length: n }, (_, i) => ({ x: x + i * step, y }));
}

/** `n` points along x whose y alternates between y and y + amplitude. */
function zigzag(n: number, amplitude: number): Point[] {
  return Array.from({ length: n }, (_, i) => ({ x: 100 + i * 2, y: 300 + (i % 2) * amplitude }));
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const moves = (strokes: Point[][]) => sum(strokes.map((s) => s.length - 1));

/** What a plan must satisfy whatever the input. */
function expectWellFormed(plan: DrawPlan, overheadMs = DEFAULT_OVERHEAD_MS) {
  expect(plan.gapMs).toHaveLength(plan.strokes.length);
  expect(plan.pauseMs).toHaveLength(plan.strokes.length);
  plan.strokes.forEach((stroke, i) => expect(plan.gapMs[i]).toHaveLength(stroke.length - 1));
  for (const gap of plan.gapMs.flat()) expect(gap).toBeGreaterThanOrEqual(MIN_MOVE_GAP_MS);
  const expected =
    plan.strokes.length === 0 ? 0 : overheadMs + sum(plan.gapMs.flat()) + sum(plan.pauseMs);
  expect(plan.estimatedMs).toBe(expected);
}

describe("planSchedule", () => {
  it("fits without change: fast is 13 ms per move and 30 ms per stroke", () => {
    const strokes = [line(10), line(10, { y: 320 }), line(10, { y: 340 })];
    const plan = planSchedule(strokes, { secondsLeft: 80, speed: "fast" });
    expect(plan.strokes).toEqual(strokes);
    expect(plan).toMatchObject({ epsilon: 0, droppedStrokes: 0, pauseMs: [30, 30, 30] });
    expect(plan.gapMs.flat()).toEqual(Array(27).fill(13));
    expect(plan.estimatedMs).toBe(500 + 27 * 13 + 3 * 30);
    expectWellFormed(plan);
  });

  it("natural: 20–30 ms per move, 120–300 ms per stroke, with jitter", () => {
    const strokes = Array.from({ length: 8 }, (_, i) => line(40, { y: 100 + i * 10 }));
    const plan = planSchedule(strokes, {
      secondsLeft: 80,
      speed: "natural",
      random: seededRandom(1),
    });
    const gaps = plan.gapMs.flat();
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(30);
    expect(new Set(gaps).size).toBeGreaterThan(5);
    for (const pause of plan.pauseMs) {
      expect(pause).toBeGreaterThanOrEqual(120);
      expect(pause).toBeLessThanOrEqual(300);
    }
    expect(gaps.every(Number.isInteger) && plan.pauseMs.every(Number.isInteger)).toBe(true);
    expectWellFormed(plan);
  });

  it("is deterministic with a seeded RNG", () => {
    const strokes = [zigzag(120, 3), line(50)];
    const options = { secondsLeft: 3, speed: "natural" } as const;
    const a = planSchedule(strokes, { ...options, random: seededRandom(42) });
    const b = planSchedule(strokes, { ...options, random: seededRandom(42) });
    const c = planSchedule(strokes, { ...options, random: seededRandom(43) });
    expect(a).toEqual(b);
    expect(c.gapMs).not.toEqual(a.gapMs);
  });

  it("fast uses no random numbers", () => {
    const random = vi.fn(() => 0.5);
    planSchedule([line(30), line(30)], { secondsLeft: 80, speed: "fast", random });
    expect(random).not.toHaveBeenCalled();
  });

  it("needs RDP: picks the smallest epsilon that fits", () => {
    // 200 points: 500 + 199 · 13 + 30 = 3,117 ms; the budget at 3 s is 1,800 ms.
    const wiggly = zigzag(200, 3);
    const plan = planSchedule([wiggly], { secondsLeft: 3, speed: "fast" });
    for (const epsilon of RDP_EPSILONS.filter((e) => e < plan.epsilon)) {
      const simplified = rdpSimplify(wiggly, epsilon);
      expect(500 + (simplified.length - 1) * 13 + 30).toBeGreaterThan(1_800);
    }
    expect(plan.epsilon).toBe(4);
    expect(plan.strokes).toEqual([rdpSimplify(wiggly, 4)]);
    expect(plan.droppedStrokes).toBe(0);
    expect(plan.estimatedMs).toBeLessThanOrEqual(1_800);

    const small = planSchedule([zigzag(200, 1)], { secondsLeft: 3, speed: "fast" });
    expect(small.epsilon).toBe(1);
  });

  it("needs stroke dropping: keeps the longest strokes, in their order", () => {
    // 50 two-point strokes (RDP can't shorten them), lengths all different, 43 ms each when fast.
    const lengths = Array.from({ length: 50 }, (_, i) => 10 + ((i * 37) % 50) * 3);
    const strokes = lengths.map((length, i) => [
      { x: 10, y: 10 + i * 10 },
      { x: 10 + length, y: 10 + i * 10 },
    ]);
    // Budget 2 s · 0.6 = 1,200 ms → 500 + k · 43 ≤ 1,200 → k = 16.
    const plan = planSchedule(strokes, { secondsLeft: 2, speed: "fast" });
    const longest16 = [...lengths].sort((a, b) => b - a).slice(0, 16);
    expect(plan.droppedStrokes).toBe(34);
    expect(plan.strokes.map((s) => s[1]!.x - s[0]!.x)).toEqual(
      lengths.filter((l) => longest16.includes(l)),
    );
    expect(plan.estimatedMs).toBe(500 + 16 * 43);
    expect(plan.epsilon).toBe(8);
    expectWellFormed(plan);
  });

  it("drops the later of two equally short strokes first", () => {
    const strokes = [
      line(2, { y: 10, step: 5 }),
      line(2, { y: 20, step: 50 }),
      line(2, { y: 30, step: 5 }),
    ];
    // Each stroke 43 ms; overhead 0 and a 100 ms budget fit two of them.
    const plan = planSchedule(strokes, {
      secondsLeft: 0.1,
      speed: "fast",
      budgetRatio: 1,
      overheadMs: 0,
    });
    expect(plan.strokes).toEqual([strokes[0], strokes[1]]);
  });

  it("a plan that exactly uses the budget fits; 1 ms less and nothing fits", () => {
    const stroke = line(2); // 13 + 30 = 43 ms, against a budget of exactly 1,000 ms
    const options = { speed: "fast", secondsLeft: 1, budgetRatio: 1 } as const;
    expect(planSchedule([stroke], { ...options, overheadMs: 957 })).toMatchObject({
      epsilon: 0,
      estimatedMs: 1_000,
    });
    expect(planSchedule([stroke], { ...options, overheadMs: 958 })).toEqual({
      strokes: [],
      gapMs: [],
      pauseMs: [],
      estimatedMs: 0,
      epsilon: 8,
      droppedStrokes: 1,
    });
  });

  it("no time left (0, negative or not a number) → empty plan", () => {
    for (const secondsLeft of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const plan = planSchedule([line(10), line(5)], { secondsLeft, speed: "fast" });
      expect(plan).toMatchObject({ strokes: [], estimatedMs: 0, droppedStrokes: 2 });
    }
  });

  it("a one-point stroke has no gaps but a pause; empty strokes are ignored; input is unchanged", () => {
    const strokes = [[{ x: 5, y: 5 }], [], line(3)];
    const copy = JSON.parse(JSON.stringify(strokes)) as typeof strokes;
    const plan = planSchedule(strokes, { secondsLeft: 80, speed: "fast" });
    expect(plan.strokes).toEqual([[{ x: 5, y: 5 }], line(3)]);
    expect(plan.gapMs).toEqual([[], [13, 13]]);
    expect(plan.pauseMs).toEqual([30, 30]);
    expect(strokes).toEqual(copy);
  });

  it("property: always well formed, within budget when not empty, nothing lost unaccounted", () => {
    const random = seededRandom(7);
    for (let run = 0; run < 400; run++) {
      const strokes = Array.from({ length: 1 + Math.floor(random() * 20) }, () => {
        let x = 400;
        let y = 300;
        return Array.from({ length: 1 + Math.floor(random() * 80) }, () => {
          x += Math.round((random() - 0.5) * 30);
          y += Math.round((random() - 0.5) * 30);
          return { x, y };
        });
      });
      const secondsLeft = random() * 30;
      const speed = random() < 0.5 ? "fast" : "natural";
      const plan = planSchedule(strokes, { secondsLeft, speed, random: seededRandom(run) });
      expectWellFormed(plan);
      if (plan.strokes.length > 0) {
        expect(plan.estimatedMs).toBeLessThanOrEqual(secondsLeft * 1000 * 0.6);
      }
      expect(plan.strokes.length + plan.droppedStrokes).toBe(strokes.length);
      if (plan.epsilon === 0) expect(plan.strokes).toEqual(strokes);
      expect(moves(plan.strokes)).toBeLessThanOrEqual(moves(strokes));
    }
  });
});
