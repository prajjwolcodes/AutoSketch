import { describe, expect, it } from "vitest";
import { parseBody, UnsupportedSvgError } from "./svg-body";

const ends = (body: string) =>
  parseBody(body, 1).map((s) => ({
    paint: s.paint,
    lines: s.polylines.map((l) => l.points.map((p) => [round(p.x), round(p.y)])),
  }));
const round = (n: number) => Math.round(n * 1000) / 1000;

describe("parseBody", () => {
  it("paint: stroke inherited from <g>, fill by SVG's default, unpainted shapes left out", () => {
    const shapes = ends(
      '<g fill="none" stroke="currentColor" stroke-width="2"><path d="M0 0h4"/></g>' +
        '<path d="M0 0h4"/>' +
        '<path fill="none" d="M9 9h1"/>',
    );
    expect(shapes).toEqual([
      {
        paint: "stroke",
        lines: [
          [
            [0, 0],
            [4, 0],
          ],
        ],
      },
      {
        paint: "fill",
        lines: [
          [
            [0, 0],
            [4, 0],
          ],
        ],
      },
    ]);
  });

  it("closes <g> scopes, so siblings after it don't inherit", () => {
    const shapes = ends('<g fill="none" stroke="#000"><path d="M0 0h1"/></g><path d="M0 0h1"/>');
    expect(shapes.map((s) => s.paint)).toEqual(["stroke", "fill"]);
  });

  it("circle: a closed loop at the radius, starting at the top", () => {
    const [shape] = parseBody('<circle cx="12" cy="12" r="3" fill="none" stroke="#000"/>', 1);
    const points = shape!.polylines[0]!.points;
    expect(shape!.polylines[0]!.closed).toBe(true);
    expect(points[0]!.x).toBeCloseTo(12, 9);
    expect(points[0]!.y).toBeCloseTo(9, 9);
    expect(points.at(-1)).toEqual(points[0]);
    for (const p of points) expect(Math.hypot(p.x - 12, p.y - 12)).toBeCloseTo(3, 9);
    expect(points.length).toBeGreaterThanOrEqual(9); // at least 8 segments
  });

  it("rect, square and rounded (rx alone sets ry), line, polyline, polygon", () => {
    expect(ends('<rect x="1" y="2" width="3" height="4"/>')[0]!.lines).toEqual([
      [
        [1, 2],
        [4, 2],
        [4, 6],
        [1, 6],
        [1, 2],
      ],
    ]);
    const rounded = parseBody('<rect width="10" height="10" rx="2"/>', 0.5)[0]!.polylines[0]!
      .points;
    expect(rounded[0]).toEqual({ x: 2, y: 0 });
    expect(rounded.some((p) => p.x === 10 && p.y === 2)).toBe(true); // ry = rx
    expect(ends('<line x1="1" y1="1" x2="5" y2="3" stroke="#000"/>')[0]!.lines).toEqual([
      [
        [1, 1],
        [5, 3],
      ],
    ]);
    expect(ends('<polyline points="0,0 2,0 2,2" stroke="#000" fill="none"/>')[0]!.lines).toEqual([
      [
        [0, 0],
        [2, 0],
        [2, 2],
      ],
    ]);
    expect(ends('<polygon points="0 0 2 0 2 2"/>')[0]!.lines).toEqual([
      [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 0],
      ],
    ]);
  });

  it("applies transforms, nested <g> ones first from the outside", () => {
    expect(ends('<g transform="translate(10 20)"><path d="M0 0h1"/></g>')[0]!.lines).toEqual([
      [
        [10, 20],
        [11, 20],
      ],
    ]);
    expect(
      ends('<g transform="translate(10,0)"><path transform="scale(2)" d="M1 1h1"/></g>')[0]!.lines,
    ).toEqual([
      [
        [12, 2],
        [14, 2],
      ],
    ]);
    expect(ends('<path transform="rotate(90 5 5)" d="M5 0h0.0"/>')[0]!.lines[0]![0]).toEqual([
      10, 5,
    ]);
    expect(ends('<path transform="matrix(1 0 0 1 3 4)" d="M0 0"/>')[0]!.lines).toEqual([[[3, 4]]]);
  });

  it("leaves out hidden and transparent shapes", () => {
    expect(ends('<path opacity="0" d="M0 0h1"/><g display="none"><path d="M0 0h1"/></g>')).toEqual(
      [],
    );
    expect(ends('<path fill-opacity=".2" d="M0 0h1"/>')).toEqual([]);
    // Percentages count; an empty value is absent (T8.8).
    expect(ends('<path opacity="40%" d="M0 0h1"/>')).toEqual([]);
    expect(ends('<path opacity="60%" d="M0 0h1"/>')).toHaveLength(1);
    expect(ends('<path opacity="" d="M0 0h1"/>')).toHaveLength(1);
  });

  it("ignores a clip to the icon's whole box, and refuses any other (v1.2)", () => {
    const icon = (d: string, id = "c") =>
      `<g fill="none"><g fill="#000" clip-path="url(#c)"><path d="M1 1h2"/></g>` +
      `<defs><clipPath id="${id}"><path fill="#fff" d="${d}"/></clipPath></defs></g>`;
    const box = { width: 32, height: 24 };
    const plain = parseBody('<path fill="#000" d="M1 1h2"/>', 1, box);
    expect(plain).toHaveLength(1);
    expect(parseBody(icon("M0 0h32v24H0z"), 1, box)).toEqual(plain);
    for (const [body, size] of [
      [icon("M0 0h32v24H0z"), undefined], // no box to compare with
      [icon("M0 0h32v32H0z"), box], // larger than the box, but not known to be harmless
      [icon("M0 .973h32v24H0z"), box],
      [icon("M4 4h8v8H4z"), box],
      [icon("M0 0h32v24H0z", "other"), box], // the clip used isn't the one defined
      [icon("M0 0h32v24H0z").replace("</clipPath>", '</clipPath><path id="x" d="M0 0"/>'), box],
    ] as const) {
      expect(() => parseBody(body, 1, size), body).toThrow(UnsupportedSvgError);
    }
    // Two clips, one of them real.
    const two =
      '<g clip-path="url(#a)"><path clip-path="url(#b)" d="M1 1h2"/></g><defs><clipPath id="a">' +
      '<path d="M0 0h32v24H0z"/></clipPath><clipPath id="b"><path d="M1 1h1v1H1z"/></clipPath></defs>';
    expect(() => parseBody(two, 1, box)).toThrow(UnsupportedSvgError);
  });

  it("refuses what it doesn't draw", () => {
    for (const body of [
      '<defs><path id="a" d="M0 0"/></defs><use href="#a"/>',
      '<path mask="url(#m)" d="M0 0h1"/>',
      '<path clip-path="url(#c)" d="M0 0h1"/>',
      '<path style="fill:red" d="M0 0h1"/>',
      '<text x="0">A</text>',
      "not markup",
      '<path d="M0 0" transform="perspective(2)"/>',
      '<path opacity="abc" d="M0 0h1"/>', // used to count as opaque (T8.8)
    ]) {
      expect(() => parseBody(body, 1), body).toThrow(UnsupportedSvgError);
    }
  });
});
