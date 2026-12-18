import { describe, expect, it } from "vitest";
import { renderPreview, type PreviewDrawing } from "./preview";

const drawing = (id: string, strokes: number, score: number): PreviewDrawing => ({
  id,
  drawing: Array.from({ length: strokes }, () => [
    [0, 10, 20],
    [5, 15, 25],
  ]),
  size: { strokes, points: strokes * 3 },
  score,
});

const render = (drawings: PreviewDrawing[], category = "cat") =>
  renderPreview(
    [
      {
        category,
        stats: null,
        eligible: drawings.length,
        method: "top-score",
        groups: [],
        drawings,
      },
    ],
    new Date("2026-12-18T00:00:00Z"),
  );

describe("renderPreview", () => {
  it("draws one 256-unit SVG per drawing and one black 2px polyline per stroke", () => {
    const html = render([drawing("a", 2, 0.9), drawing("b", 3, 0.6)]);
    expect(html.match(/<svg viewBox="0 0 256 256"/g)).toHaveLength(2);
    expect(html.match(/<polyline /g)).toHaveLength(5);
    expect(html).toContain('points="0,5 10,15 20,25" fill="none" stroke="#000" stroke-width="2"');
    expect(html).toContain("grid-template-columns: repeat(6,");
  });

  it("labels each drawing with strokes, points and score", () => {
    expect(render([drawing("a", 2, 0.875)])).toContain(
      "<figcaption>2 strokes · 6 pts · 0.88</figcaption>",
    );
  });

  it("sorts each grid by stroke count, then score", () => {
    const html = render([drawing("c", 3, 0.5), drawing("a", 2, 0.6), drawing("b", 3, 0.9)]);
    const order = [...html.matchAll(/aria-label="key_id (\w)"/g)].map((m) => m[1]);
    expect(order).toEqual(["a", "b", "c"]);
  });

  it("repeats a one-point stroke's point so it shows as a dot", () => {
    const dot: PreviewDrawing = {
      id: "dot",
      drawing: [[[7], [9]]],
      size: { strokes: 1, points: 1 },
      score: 1,
    };
    expect(render([dot])).toContain('points="7,9 7,9"');
  });

  it("lists the slots per stroke count when there are groups", () => {
    const html = renderPreview(
      [
        {
          category: "circle",
          stats: null,
          eligible: 300,
          method: "proportional",
          groups: [
            { strokes: 1, eligible: 280, slots: 28 },
            { strokes: 2, eligible: 20, slots: 2 },
          ],
          drawings: [],
        },
      ],
      new Date("2026-12-18T00:00:00Z"),
    );
    expect(html).toContain("Slots per stroke count (of eligible): 1: 28 (280) · 2: 2 (20)");
    expect(render([])).not.toContain("Slots per stroke count");
  });

  it("escapes category names", () => {
    expect(render([], "<b>&")).toContain("<h2>&lt;b&gt;&amp;</h2>");
  });
});
