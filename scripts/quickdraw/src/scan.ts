import type { Stroke } from "@autosketch/shared";
import { measure, withinLimits, type DrawingSize } from "./filter";
import { parseRecord } from "./record";

export const DATA_BASE_URL = "https://storage.googleapis.com/quickdraw_dataset/full/simplified";

/** Spec 04 §1: the category name, URL-encoded (`The%20Eiffel%20Tower.ndjson`). */
export function categoryUrl(category: string): string {
  return `${DATA_BASE_URL}/${encodeURIComponent(category)}.ndjson`;
}

export type Candidate = { id: string; drawing: Stroke[]; size: DrawingSize };

export type ScanResult = {
  /** Lines that passed the filter, in file order. Scored afterwards, against all of them (§2 step 4). */
  candidates: Candidate[];
  /** Response body bytes actually read before stopping. */
  bytesRead: number;
  /** The file's full size from Content-Length, if the server sent it. */
  totalBytes: number | null;
  /** Non-empty lines parsed. */
  linesScanned: number;
  /** Lines that were malformed JSON or didn't match spec 04 §1. */
  invalidLines: number;
  /** Valid lines with `recognized: false`. */
  unrecognizedLines: number;
  /** Recognized lines outside the stroke/point limits (spec 04 §2 step 2). */
  rejectedLines: number;
  /** True when `maxCandidates` was reached and the request was aborted before the end of the file. */
  stoppedEarly: boolean;
};

export type ScanOptions = {
  /** Spec 04 §2 step 3: stop once this many lines have passed the filter. */
  maxCandidates: number;
  /** Injectable for tests. */
  fetch?: typeof fetch;
};

/**
 * Streams one ndjson file, keeps the lines that pass the filter (spec 04 §2), and stops at
 * `maxCandidates` by aborting the HTTP request, so the rest of the file is never downloaded.
 */
export async function scanNdjson(url: string, options: ScanOptions): Promise<ScanResult> {
  const { maxCandidates, fetch: fetchFn = fetch } = options;
  if (!Number.isInteger(maxCandidates) || maxCandidates < 1) {
    throw new RangeError(`maxCandidates must be a positive integer, got ${maxCandidates}`);
  }

  const controller = new AbortController();
  const response = await fetchFn(url, { signal: controller.signal });
  if (!response.ok || response.body === null) {
    controller.abort();
    throw new Error(`GET ${url} failed: HTTP ${response.status}`);
  }

  const length = response.headers.get("content-length");
  const result: ScanResult = {
    candidates: [],
    bytesRead: 0,
    totalBytes: length === null ? null : Number(length),
    linesScanned: 0,
    invalidLines: 0,
    unrecognizedLines: 0,
    rejectedLines: 0,
    stoppedEarly: false,
  };

  /** Handles one line; returns true once the candidate limit is reached. */
  const take = (line: string): boolean => {
    if (line.trim() === "") return false;
    result.linesScanned++;
    const record = parseRecord(line);
    if (record === null) {
      result.invalidLines++;
      return false;
    }
    if (!record.recognized) {
      result.unrecognizedLines++;
      return false;
    }
    const size = measure(record.drawing);
    if (!withinLimits(size)) {
      result.rejectedLines++;
      return false;
    }
    result.candidates.push({ id: record.key_id, drawing: record.drawing, size });
    return result.candidates.length >= maxCandidates;
  };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let partial = "";
  let reachedEnd = false;
  try {
    read: for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        reachedEnd = true;
        break;
      }
      result.bytesRead += value.byteLength;
      const lines = (partial + decoder.decode(value, { stream: true })).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) {
        if (take(line)) {
          result.stoppedEarly = true;
          break read;
        }
      }
    }
    if (reachedEnd) take(partial + decoder.decode());
  } finally {
    if (reachedEnd) {
      reader.releaseLock();
    } else {
      // Stopped early (or failed): abort the request itself, closing the connection, so the rest
      // of the file is never downloaded.
      controller.abort();
      await reader.cancel().catch(() => {});
    }
  }
  return result;
}
