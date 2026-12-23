// Is the canvas blank? Asked when the switch goes ON mid-turn, and after "Draw another" has cleared
// it (docs/specs/01-architecture.md).

/** About how many pixels the blank check samples. */
export const BLANK_SAMPLES = 2_000;
/** The lowest channel value that counts as white after a clear: Brave adds noise to pixel reads. */
export const NEAR_WHITE = 250;
/** A mid-turn start draws only with at least this many seconds on the clock. */
export const LATE_START_MIN_SECONDS = 10;

/**
 * True when about `samples` pixels on an even grid over the whole canvas are all white: every
 * channel, alpha too, at least `whiteFrom`. The default, 255, is pure white. `pixels` is
 * `getImageData(0, 0, width, height).data`.
 */
export function isBlankCanvas(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  { samples = BLANK_SAMPLES, whiteFrom = 255 }: { samples?: number; whiteFrom?: number } = {},
): boolean {
  if (width < 1 || height < 1 || pixels.length < width * height * 4) return false;
  const columns = Math.max(1, Math.min(width, Math.round(Math.sqrt((samples * width) / height))));
  const rows = Math.max(1, Math.min(height, Math.round(samples / columns)));
  for (let row = 0; row < rows; row++) {
    const y = Math.floor(((row + 0.5) * height) / rows);
    for (let column = 0; column < columns; column++) {
      const x = Math.floor(((column + 0.5) * width) / columns);
      const i = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel++) {
        if ((pixels[i + channel] as number) < whiteFrom) return false;
      }
    }
  }
  return true;
}

/** The clock's seconds, if its text is a whole number (spec 02 §1 `clock`); else null. */
export function parseClockSeconds(text: string | null | undefined): number | null {
  const trimmed = text?.trim() ?? "";
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}
