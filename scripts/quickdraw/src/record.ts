import type { Stroke } from "@autosketch/shared";

/** One line of a Quick, Draw! simplified ndjson file (docs/specs/04-backend-api.md §1). */
export type QDRecord = {
  word: string;
  countrycode: string;
  timestamp: string;
  recognized: boolean;
  key_id: string;
  drawing: Stroke[];
};

/**
 * Parses one ndjson line. Returns null for malformed JSON or a record that doesn't match spec 04 §1
 * (wrong field types, strokes whose x and y arrays differ in length, coordinates outside 0..255).
 */
export function parseRecord(line: string): QDRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const r = value as Record<string, unknown>;
  if (
    typeof r.word !== "string" ||
    typeof r.countrycode !== "string" ||
    typeof r.timestamp !== "string" ||
    typeof r.recognized !== "boolean" ||
    typeof r.key_id !== "string" ||
    !isDrawing(r.drawing)
  ) {
    return null;
  }
  return {
    word: r.word,
    countrycode: r.countrycode,
    timestamp: r.timestamp,
    recognized: r.recognized,
    key_id: r.key_id,
    drawing: r.drawing,
  };
}

function isDrawing(value: unknown): value is Stroke[] {
  return Array.isArray(value) && value.every(isStroke);
}

function isStroke(value: unknown): value is Stroke {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isCoordinates(value[0]) &&
    isCoordinates(value[1]) &&
    value[0].length === value[1].length
  );
}

function isCoordinates(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((v) => Number.isInteger(v) && v >= 0 && v <= 255);
}
