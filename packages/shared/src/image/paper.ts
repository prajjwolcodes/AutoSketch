// The image on paper (docs/specs/09-image-fallback.md §4, steps 2–4): what is see-through becomes
// paper, a plain background becomes flat, and a drawing on dark is turned into its negative, so that
// in the end the drawing is always the darker part.
//
// Indexes in this folder stay inside their arrays by construction; hence the `!`s.

/** Pixels as a canvas gives them (`ImageData`): red, green, blue, alpha, row by row. */
export type Raster = {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
};

/** Red, green and blue on their own, 0–255. */
export type Planes = readonly [Float32Array, Float32Array, Float32Array];

/** From this alpha a pixel counts as solid. */
const SOLID_ALPHA = 128;
/** More see-through pixels than this share: the image has a see-through background. */
const SEE_THROUGH_SHARE = 0.02;
/** Brighter than this on average, a drawing would be lost on white paper. */
const NEARLY_WHITE = 200;
/** A plain background: this share of the border's pixels is this near to the border's median color. */
const PLAIN_BORDER_SHARE = 0.75;
const PLAIN_TOLERANCE = 24;
/** Darker than this on average, a background is dark. */
const DARK = 100;

const RGB = [0, 1, 2] as const;
const brightness = (red: number, green: number, blue: number) =>
  0.299 * red + 0.587 * green + 0.114 * blue;

export function onPaper(raster: Raster): Planes {
  const { width, height, data } = raster;
  const count = width * height;
  let solid = 0;
  let light = 0;
  for (let i = 0; i < count; i++) {
    if (data[i * 4 + 3]! < SOLID_ALPHA) continue;
    solid += 1;
    light += brightness(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);
  }
  const seeThrough = count - solid > count * SEE_THROUGH_SHARE;
  const blackPaper = seeThrough && solid > 0 && light / solid > NEARLY_WHITE;

  const paper = blackPaper ? 0 : 255;
  const planes = RGB.map((channel) => {
    const plane = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const alpha = data[i * 4 + 3]! / 255;
      plane[i] = data[i * 4 + channel]! * alpha + paper * (1 - alpha);
    }
    return plane;
  }) as [Float32Array, Float32Array, Float32Array];

  const background = seeThrough ? null : plainBackground(raster);
  const dark = background === null ? blackPaper : flatten(planes, background) < DARK;
  if (dark) for (const plane of planes) plane.forEach((value, i) => (plane[i] = 255 - value));
  return planes;
}

/**
 * The pixels of a plain background: near the border's median color, and connected to the border by
 * such pixels. Null if the border isn't plain.
 */
function plainBackground({ width, height, data }: Raster): Set<number> | null {
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) border.push(y * width, y * width + width - 1);

  const value = (i: number, channel: number) =>
    data[i * 4 + 3]! < SOLID_ALPHA ? 255 : data[i * 4 + channel]!;
  const median = RGB.map((channel) => {
    const sorted = border.map((i) => value(i, channel)).sort((a, b) => a - b);
    return sorted[sorted.length >> 1]!;
  });
  const isNear = (i: number) =>
    RGB.every((channel) => Math.abs(value(i, channel) - median[channel]!) <= PLAIN_TOLERANCE);

  const near = border.filter(isNear);
  if (near.length < border.length * PLAIN_BORDER_SHARE) return null;
  // A Set grows while it is walked through, so this follows the background in from the border. Past
  // the image's left or right side lies another border pixel: if it is near, it is in here already.
  const background = new Set(near);
  for (const i of background) {
    for (const j of [i - 1, i + 1, i - width, i + width]) {
      if (j >= 0 && j < width * height && isNear(j)) background.add(j);
    }
  }
  return background;
}

/** Gives the background its mean color, so paper grain and JPEG noise draw nothing. Returns its brightness. */
function flatten(planes: Planes, background: ReadonlySet<number>): number {
  const [red, green, blue] = planes.map((plane) => {
    let sum = 0;
    for (const i of background) sum += plane[i]!;
    const mean = sum / background.size;
    for (const i of background) plane[i] = mean;
    return mean;
  }) as [number, number, number];
  return brightness(red, green, blue);
}
