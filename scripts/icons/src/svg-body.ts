// An Iconify icon body (the SVG markup inside <svg>) → polylines (docs/specs/08-icon-source.md §3).
// Handles the shapes line icons use (path, circle, ellipse, rect, line, polyline, polygon), <g>
// nesting with inherited paint and transforms. Anything else is refused, never guessed at.
import { flattenPath, type Polyline, type Pt } from "./svg-path";

/** How an element is painted: its outline is a line drawn along it, or the edge of a filled area. */
export type Paint = "stroke" | "fill";
export type Shape = { paint: Paint; polylines: Polyline[] };

/** SVG features we don't draw. An icon that uses any of them is skipped. */
export class UnsupportedSvgError extends Error {
  constructor(readonly feature: string) {
    super(`unsupported SVG feature: ${feature}`);
    this.name = "UnsupportedSvgError";
  }
}

/** a b c d e f: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

type Inherited = { fill: string; stroke: string; transform: Matrix; hidden: boolean };

const SHAPES = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"]);
const REFUSED_ATTRIBUTES = [
  "mask",
  "clip-path",
  "filter",
  "marker-start",
  "marker-mid",
  "marker-end",
];

type Box = { width: number; height: number };

/**
 * The body without its clips to the icon's whole box, which cut nothing off: drawing programs export
 * them (71 of Fluent's icons). Any other clip stays, and gets the icon refused.
 */
function withoutBoxClips(body: string, { width, height }: Box): string {
  const whole = `M0 0h${width}v${height}H0z`;
  const ids = new Set<string>();
  const clip = /<clipPath id="([^"]+)"><path(?: fill="[^"]*")? d="([^"]*)"\/><\/clipPath>/g;
  const rest = body.replace(clip, (all, id: string, d: string) => {
    if (d !== whole) return all;
    ids.add(id);
    return "";
  });
  if (ids.size === 0) return body;
  return rest
    .replaceAll("<defs></defs>", "")
    .replace(/ clip-path="url\(#([^")]+)\)"/g, (all, id: string) => (ids.has(id) ? "" : all));
}

/**
 * Every painted shape in the body, in document order, with its transform applied. `step` is the
 * flattening step in the icon's own units (see `flattenPath`). Unpainted shapes (fill and stroke
 * both none) and fully transparent ones are left out. `box` is the icon's size, to know a clip that
 * cuts nothing.
 */
export function parseBody(markup: string, step: number, box?: Box): Shape[] {
  const body = box === undefined ? markup : withoutBoxClips(markup, box);
  const shapes: Shape[] = [];
  // SVG's initial values: shapes are filled black and not stroked.
  const stack: Inherited[] = [
    { fill: "black", stroke: "none", transform: IDENTITY, hidden: false },
  ];
  const tag = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/gy;
  let i = 0;
  while (i < body.length) {
    const ws = /\s*/y;
    ws.lastIndex = i;
    ws.exec(body);
    i = ws.lastIndex;
    if (i >= body.length) break;
    tag.lastIndex = i;
    const match = tag.exec(body);
    if (match === null) throw new UnsupportedSvgError(`markup "${body.slice(i, i + 20)}"`);
    i = tag.lastIndex;
    const [, closing, name = "", attributeText = "", selfClosing] = match;
    if (closing) {
      if (name === "g") stack.pop();
      continue;
    }
    if (name !== "g" && !SHAPES.has(name)) throw new UnsupportedSvgError(`<${name}>`);
    const attributes = parseAttributes(attributeText);
    for (const refused of REFUSED_ATTRIBUTES) {
      if (attributes.has(refused)) throw new UnsupportedSvgError(`${refused}=`);
    }
    if (attributes.has("style")) throw new UnsupportedSvgError("style=");
    const parent = stack.at(-1) as Inherited;
    const own: Inherited = {
      fill: attributes.get("fill") ?? parent.fill,
      stroke: attributes.get("stroke") ?? parent.stroke,
      transform: multiply(parent.transform, parseTransform(attributes.get("transform") ?? "")),
      hidden:
        parent.hidden ||
        isTransparent(attributes.get("opacity")) ||
        attributes.get("display") === "none" ||
        attributes.get("visibility") === "hidden",
    };
    if (name === "g") {
      if (!selfClosing) stack.push(own);
      continue;
    }
    if (!selfClosing) throw new UnsupportedSvgError(`<${name}> with content`);
    const fillOn = own.fill !== "none" && !isTransparent(attributes.get("fill-opacity"));
    const strokeOn = own.stroke !== "none" && !isTransparent(attributes.get("stroke-opacity"));
    if (own.hidden || (!fillOn && !strokeOn)) continue;
    const polylines = shapePolylines(name, attributes, step).map((line) => ({
      closed: line.closed,
      points: line.points.map((p) => apply(own.transform, p)),
    }));
    if (polylines.length > 0) shapes.push({ paint: strokeOn ? "stroke" : "fill", polylines });
  }
  return shapes;
}

function parseAttributes(text: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const [, key = "", value = ""] of text.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) {
    attributes.set(key, value.trim());
  }
  return attributes;
}

/**
 * An opacity below 0.5. A number or a percentage; an empty value counts as absent. Anything else is
 * refused rather than drawn (hardened in T8.8: "abc" used to count as opaque).
 */
function isTransparent(opacity: string | undefined): boolean {
  if (opacity === undefined || opacity === "") return false;
  const value = opacity.endsWith("%") ? Number(opacity.slice(0, -1)) / 100 : Number(opacity);
  if (!Number.isFinite(value)) throw new UnsupportedSvgError(`opacity "${opacity}"`);
  return value < 0.5;
}

function num(attributes: Map<string, string>, key: string, fallback = 0): number {
  const raw = attributes.get(key);
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new UnsupportedSvgError(`${key}="${raw}"`);
  return value;
}

function shapePolylines(name: string, a: Map<string, string>, step: number): Polyline[] {
  switch (name) {
    case "path":
      return flattenPath(a.get("d") ?? "", step);
    case "circle": {
      const r = num(a, "r");
      return r > 0 ? ellipse(num(a, "cx"), num(a, "cy"), r, r, step) : [];
    }
    case "ellipse": {
      const rx = num(a, "rx");
      const ry = num(a, "ry");
      return rx > 0 && ry > 0 ? ellipse(num(a, "cx"), num(a, "cy"), rx, ry, step) : [];
    }
    case "rect": {
      const x = num(a, "x");
      const y = num(a, "y");
      const w = num(a, "width");
      const h = num(a, "height");
      if (!(w > 0 && h > 0)) return [];
      // SVG 2: a missing rx/ry takes the other's value; both are capped at half the side.
      let rx = a.has("rx") ? num(a, "rx") : a.has("ry") ? num(a, "ry") : 0;
      let ry = a.has("ry") ? num(a, "ry") : rx;
      rx = Math.min(Math.max(rx, 0), w / 2);
      ry = Math.min(Math.max(ry, 0), h / 2);
      const d =
        rx > 0 && ry > 0
          ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}` +
            `A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}` +
            `V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
          : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      return flattenPath(d, step);
    }
    case "line":
      return [
        {
          closed: false,
          points: [
            { x: num(a, "x1"), y: num(a, "y1") },
            { x: num(a, "x2"), y: num(a, "y2") },
          ],
        },
      ];
    case "polyline":
    case "polygon": {
      const values = (a.get("points") ?? "")
        .trim()
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      if (values.some((v) => !Number.isFinite(v))) throw new UnsupportedSvgError("points=");
      const points: Pt[] = [];
      for (let k = 0; k + 1 < values.length; k += 2) {
        points.push({ x: values[k] as number, y: values[k + 1] as number });
      }
      if (points.length === 0) return [];
      const closed = name === "polygon";
      if (closed) points.push({ ...(points[0] as Pt) });
      return [{ closed, points }];
    }
    default:
      throw new UnsupportedSvgError(`<${name}>`);
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, step: number): Polyline[] {
  const n = Math.min(128, Math.max(8, Math.ceil((2 * Math.PI * Math.max(rx, ry)) / step)));
  const points: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    // Start at the top, like a hand-drawn circle; the last point closes the loop exactly.
    const t = -Math.PI / 2 + (2 * Math.PI * (k % n)) / n;
    points.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) });
  }
  return [{ closed: true, points }];
}

function parseTransform(text: string): Matrix {
  let m: Matrix = IDENTITY;
  const rest = text.replace(/([a-zA-Z]+)\s*\(([^)]*)\)/g, (_, fn: string, args: string) => {
    const v = args
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (v.some((n) => !Number.isFinite(n))) throw new UnsupportedSvgError(`transform ${fn}`);
    m = multiply(m, transformMatrix(fn, v));
    return "";
  });
  if (rest.trim().replace(/,/g, "") !== "") throw new UnsupportedSvgError(`transform "${text}"`);
  return m;
}

function transformMatrix(fn: string, v: number[]): Matrix {
  const [p = 0, q, r] = v;
  switch (fn) {
    case "matrix":
      if (v.length !== 6) throw new UnsupportedSvgError("matrix()");
      return v as Matrix;
    case "translate":
      return [1, 0, 0, 1, p, q ?? 0];
    case "scale":
      return [p, 0, 0, q ?? p, 0, 0];
    case "rotate": {
      const t = (p * Math.PI) / 180;
      const rot: Matrix = [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0];
      if (q === undefined) return rot;
      const cy = r ?? 0;
      return multiply(multiply([1, 0, 0, 1, q, cy], rot), [1, 0, 0, 1, -q, -cy]);
    }
    case "skewX":
      return [1, 0, Math.tan((p * Math.PI) / 180), 1, 0, 0];
    case "skewY":
      return [1, Math.tan((p * Math.PI) / 180), 0, 1, 0, 0];
    default:
      throw new UnsupportedSvgError(`transform ${fn}()`);
  }
}

/** m · n: apply n first, then m. */
function multiply(m: Matrix, n: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const [g, h, i, j, k, l] = n;
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ];
}

function apply([a, b, c, d, e, f]: Matrix, { x, y }: Pt): Pt {
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}
