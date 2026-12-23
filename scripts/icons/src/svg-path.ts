// SVG path data → polylines (docs/specs/08-icon-source.md §3): every command of the SVG path
// grammar, curves and arcs flattened into short straight segments.

export type Pt = { x: number; y: number };
/** One subpath. `closed` when it ended with Z (its last point is then its first). */
export type Polyline = { points: Pt[]; closed: boolean };

/** Most segments one curve or arc is split into. */
const MAX_SEGMENTS = 128;

/**
 * Flattens path data. Curves and arcs are cut into segments of at most about `step` units (in
 * the path's own coordinates), measured along the control polygon for Béziers and along the arc
 * itself for arcs. Each M starts a new polyline. Throws `SyntaxError` on data it can't read.
 */
export function flattenPath(d: string, step: number): Polyline[] {
  if (!(step > 0)) throw new RangeError(`step must be > 0, got ${step}`);
  const scan = new Scanner(d);
  const out: Polyline[] = [];
  let current: Pt[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  /** The second control point of the last C/S, or the control point of the last Q/T. */
  let lastCubic: Pt | null = null;
  let lastQuad: Pt | null = null;

  const finish = (closed: boolean) => {
    if (current.length > 0) out.push({ points: current, closed });
    current = [];
  };
  const lineTo = (nx: number, ny: number) => {
    ensureStarted();
    current.push({ x: nx, y: ny });
    x = nx;
    y = ny;
  };
  // After Z, a drawing command without an M starts a new subpath at the same start point
  // (x, y are back at the start then).
  const ensureStarted = () => {
    if (current.length === 0) current.push({ x, y });
  };

  let command = scan.command();
  if (command === null) {
    if (scan.atEnd()) return [];
    throw new SyntaxError(`path data must start with a command: ${preview(d)}`);
  }
  while (command !== null) {
    const relative = command === command.toLowerCase();
    const upper = command.toUpperCase();
    const ox = () => (relative ? x : 0);
    const oy = () => (relative ? y : 0);
    let first = true;
    do {
      switch (upper) {
        case "M": {
          const nx = scan.number() + ox();
          const ny = scan.number() + oy();
          if (first) {
            finish(false);
            current = [{ x: nx, y: ny }];
            x = startX = nx;
            y = startY = ny;
          } else {
            lineTo(nx, ny); // extra pairs after M are implicit L
          }
          lastCubic = lastQuad = null;
          break;
        }
        case "L": {
          const nx = scan.number() + ox();
          const ny = scan.number() + oy();
          lineTo(nx, ny);
          lastCubic = lastQuad = null;
          break;
        }
        case "H":
          lineTo(scan.number() + ox(), y);
          lastCubic = lastQuad = null;
          break;
        case "V":
          lineTo(x, scan.number() + oy());
          lastCubic = lastQuad = null;
          break;
        case "C":
        case "S": {
          const c1: Pt =
            upper === "C"
              ? { x: scan.number() + ox(), y: scan.number() + oy() }
              : lastCubic === null
                ? { x, y }
                : { x: 2 * x - lastCubic.x, y: 2 * y - lastCubic.y };
          const c2 = { x: scan.number() + ox(), y: scan.number() + oy() };
          const end = { x: scan.number() + ox(), y: scan.number() + oy() };
          ensureStarted();
          cubic({ x, y }, c1, c2, end, step, current);
          x = end.x;
          y = end.y;
          lastCubic = c2;
          lastQuad = null;
          break;
        }
        case "Q":
        case "T": {
          const c: Pt =
            upper === "Q"
              ? { x: scan.number() + ox(), y: scan.number() + oy() }
              : lastQuad === null
                ? { x, y }
                : { x: 2 * x - lastQuad.x, y: 2 * y - lastQuad.y };
          const end = { x: scan.number() + ox(), y: scan.number() + oy() };
          ensureStarted();
          quadratic({ x, y }, c, end, step, current);
          x = end.x;
          y = end.y;
          lastQuad = c;
          lastCubic = null;
          break;
        }
        case "A": {
          const rx = scan.number();
          const ry = scan.number();
          const rotation = scan.number();
          const largeArc = scan.flag();
          const sweep = scan.flag();
          const end = { x: scan.number() + ox(), y: scan.number() + oy() };
          ensureStarted();
          arc({ x, y }, rx, ry, rotation, largeArc, sweep, end, step, current);
          x = end.x;
          y = end.y;
          lastCubic = lastQuad = null;
          break;
        }
        case "Z":
          if (current.length > 0) {
            const head = current[0] as Pt;
            const tail = current.at(-1) as Pt;
            if (head.x !== tail.x || head.y !== tail.y) current.push({ ...head });
            finish(true);
          }
          x = startX;
          y = startY;
          lastCubic = lastQuad = null;
          break;
        default:
          throw new SyntaxError(`unknown path command "${command}" in ${preview(d)}`);
      }
      first = false;
      // Z takes no arguments; every other command repeats while numbers follow.
    } while (upper !== "Z" && scan.hasNumber());
    command = scan.command();
    if (command === null && !scan.atEnd()) {
      throw new SyntaxError(`unexpected "${scan.rest()}" in ${preview(d)}`);
    }
  }
  finish(false);
  return out;
}

function segmentsFor(length: number, step: number): number {
  return Math.min(MAX_SEGMENTS, Math.max(1, Math.ceil(length / step)));
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Appends the curve's points after p0 (p0 itself is already in `out`). */
function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, step: number, out: Pt[]): void {
  const n = segmentsFor(dist(p0, p1) + dist(p1, p2) + dist(p2, p3), step);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const e = t * t * t;
    out.push({
      x: a * p0.x + b * p1.x + c * p2.x + e * p3.x,
      y: a * p0.y + b * p1.y + c * p2.y + e * p3.y,
    });
  }
}

function quadratic(p0: Pt, p1: Pt, p2: Pt, step: number, out: Pt[]): void {
  const n = segmentsFor(dist(p0, p1) + dist(p1, p2), step);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push({
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    });
  }
}

/**
 * An elliptical arc from p0 to p1, converted from SVG's endpoint form to its center form
 * (SVG 1.1 appendix F.6.5), with out-of-range radii scaled up (F.6.6).
 */
function arc(
  p0: Pt,
  rxIn: number,
  ryIn: number,
  rotationDeg: number,
  largeArc: 0 | 1,
  sweep: 0 | 1,
  p1: Pt,
  step: number,
  out: Pt[],
): void {
  if (p0.x === p1.x && p0.y === p1.y) return; // F.6.2: no arc at all
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) {
    out.push({ ...p1 }); // F.6.2: a straight line
    return;
  }
  const phi = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    const k = Math.sqrt(lambda);
    rx *= k;
    ry *= k;
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let coef = Math.sqrt(Math.max(0, num / den));
  if (largeArc === sweep) coef = -coef;
  const cx1 = (coef * rx * y1) / ry;
  const cy1 = (-coef * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (p0.x + p1.x) / 2;
  const cy = sin * cx1 + cos * cy1 + (p0.y + p1.y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const theta1 = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (sweep === 0 && delta > 0) delta -= 2 * Math.PI;
  if (sweep === 1 && delta < 0) delta += 2 * Math.PI;
  const n = segmentsFor(Math.abs(delta) * Math.max(rx, ry), step);
  for (let i = 1; i <= n; i++) {
    if (i === n) {
      out.push({ ...p1 }); // land exactly on the endpoint
      break;
    }
    const t = theta1 + (delta * i) / n;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    out.push({ x: cos * ex - sin * ey + cx, y: sin * ex + cos * ey + cy });
  }
}

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

/** Reads path data one token at a time. Arc flags are single characters ("a1 1 0 012 2"). */
class Scanner {
  private i = 0;
  constructor(private readonly s: string) {}

  private skip(): void {
    while (this.i < this.s.length && /[\s,]/.test(this.s[this.i] as string)) this.i++;
  }

  atEnd(): boolean {
    this.skip();
    return this.i >= this.s.length;
  }

  rest(): string {
    return this.s.slice(this.i, this.i + 20);
  }

  command(): string | null {
    this.skip();
    const c = this.s[this.i];
    if (c !== undefined && /[MmLlHhVvCcSsQqTtAaZz]/.test(c)) {
      this.i++;
      return c;
    }
    return null;
  }

  hasNumber(): boolean {
    this.skip();
    const c = this.s[this.i];
    return c !== undefined && /[+\-.\d]/.test(c);
  }

  number(): number {
    this.skip();
    NUMBER.lastIndex = this.i;
    const match = NUMBER.exec(this.s);
    if (match === null) throw new SyntaxError(`expected a number at "${this.rest()}"`);
    this.i = NUMBER.lastIndex;
    const value = Number(match[0]);
    // "1e999" is Infinity: no drawing can use it (hardened in T8.8).
    if (!Number.isFinite(value)) throw new SyntaxError(`number out of range: "${match[0]}"`);
    return value;
  }

  flag(): 0 | 1 {
    this.skip();
    const c = this.s[this.i];
    if (c !== "0" && c !== "1") throw new SyntaxError(`expected an arc flag at "${this.rest()}"`);
    this.i++;
    return c === "1" ? 1 : 0;
  }
}

function preview(d: string): string {
  return d.length > 60 ? `${d.slice(0, 60)}…` : d;
}
