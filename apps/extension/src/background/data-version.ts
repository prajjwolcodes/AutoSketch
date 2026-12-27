// Which data the API has now (docs/specs/01-architecture.md "Background worker"): what the background
// caches is kept only for as long as this stays the same. So a drawing that was taken out of the data, or
// a corrected recipe, reaches a browser that has been open for days with the next word.
import { record } from "./check";

/**
 * An answer counts this long: the check made while the user chooses a word serves the turn that follows,
 * and two requests at once share one.
 */
export const VERSION_FRESH_MS = 30_000;
/** Shorter than for a drawing: without an answer, the cached drawings are used as they are. */
export const VERSION_TIMEOUT_MS = 3_000;

export type DataVersion = {
  /** The data's hashes, as one string; null if the API can't be asked, which says nothing about them. */
  current(): Promise<string | null>;
};

export type DataVersionOptions = {
  /** API base URL without a trailing slash (`resolveApiBase`). */
  base: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Clock in ms. Default `Date.now`. */
  now?: () => number;
};

export function createDataVersion({
  base,
  fetch: fetchImpl = (input, init) => fetch(input, init),
  timeoutMs = VERSION_TIMEOUT_MS,
  now = Date.now,
}: DataVersionOptions): DataVersion {
  let last: { at: number; answer: Promise<string | null> } | null = null;

  async function ask(): Promise<string | null> {
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const response = await fetchImpl(`${base}/api/health`, { signal, cache: "no-store" });
      if (!response.ok) return null;
      const { dataHash, iconsHash, scenesHash } = record(await response.json());
      if (typeof dataHash !== "string" || typeof iconsHash !== "string") return null;
      // An API from before M11 has no scenes.
      return [dataHash, iconsHash, ...(typeof scenesHash === "string" ? [scenesHash] : [])].join();
    } catch {
      return null;
    }
  }

  return {
    current() {
      const at = now();
      // A clock that was set back must not keep an old answer for ever.
      if (last === null || at - last.at >= VERSION_FRESH_MS || at < last.at) {
        last = { at, answer: ask() };
      }
      return last.answer;
    },
  };
}
