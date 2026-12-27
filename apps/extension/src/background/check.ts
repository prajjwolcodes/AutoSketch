// Reading what the API or the session storage gave us: enough of a check that nothing later on can crash
// on it.
import type { LibraryDrawing, QDDrawing } from "@autosketch/shared";

/** The value's fields; none for anything that isn't an object. */
export function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function isDrawing(value: unknown): value is QDDrawing & LibraryDrawing {
  const { id, strokes } = record(value);
  return (
    typeof id === "string" &&
    Array.isArray(strokes) &&
    strokes.every(
      (stroke: unknown) =>
        Array.isArray(stroke) &&
        stroke.length === 2 &&
        stroke.every(
          (axis: unknown) => Array.isArray(axis) && axis.every((n) => typeof n === "number"),
        ),
    )
  );
}
