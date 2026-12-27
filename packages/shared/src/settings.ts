// Extension settings: defaults and reading what storage holds (docs/specs/01-architecture.md).
import type { ImageDetail } from "./image/levels";
import type { BrushSize, DrawingStyle, Settings, Speed } from "./messages";

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze<Settings>({
  enabled: false,
  speed: "fast",
  brush: "auto",
  startDelayMs: [1000, 2500],
  stopWhenUserDraws: true,
  imageDetail: "medium",
  drawingStyle: "rich",
});

/** Every `BrushSize`, smallest first. */
export const BRUSH_SIZE_VALUES: readonly BrushSize[] = [4, 10, 20, 32, 40];
/** Every `ImageDetail`, least first, as on the popup's slider. */
export const IMAGE_DETAIL_VALUES: readonly ImageDetail[] = ["low", "medium", "high"];
const SPEEDS: readonly Speed[] = ["fast", "natural"];
const STYLES: readonly DrawingStyle[] = ["simple", "rich"];
/** The longest start delay accepted from storage. */
export const MAX_START_DELAY_MS = 60_000;

/**
 * Settings from whatever `chrome.storage.sync` holds under `settings`: each field that is missing
 * or invalid gets its default, so a partial or corrupt value never breaks the extension.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const value: Record<string, unknown> = typeof raw === "object" && raw !== null ? { ...raw } : {};
  const { enabled, speed, brush, startDelayMs, stopWhenUserDraws, imageDetail, drawingStyle } =
    value;
  return {
    enabled: typeof enabled === "boolean" ? enabled : DEFAULT_SETTINGS.enabled,
    speed: SPEEDS.find((s) => s === speed) ?? DEFAULT_SETTINGS.speed,
    brush:
      brush === "auto"
        ? "auto"
        : (BRUSH_SIZE_VALUES.find((s) => s === brush) ?? DEFAULT_SETTINGS.brush),
    startDelayMs: validDelay(startDelayMs) ?? [...DEFAULT_SETTINGS.startDelayMs],
    stopWhenUserDraws:
      typeof stopWhenUserDraws === "boolean"
        ? stopWhenUserDraws
        : DEFAULT_SETTINGS.stopWhenUserDraws,
    imageDetail:
      IMAGE_DETAIL_VALUES.find((detail) => detail === imageDetail) ?? DEFAULT_SETTINGS.imageDetail,
    drawingStyle: STYLES.find((style) => style === drawingStyle) ?? DEFAULT_SETTINGS.drawingStyle,
  };
}

function validDelay(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [min, max] = value as unknown[];
  if (typeof min !== "number" || typeof max !== "number") return null;
  if (!(min >= 0 && min <= max && max <= MAX_START_DELAY_MS)) return null;
  return [min, max];
}
