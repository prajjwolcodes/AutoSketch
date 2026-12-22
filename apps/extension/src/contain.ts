// Error containment (docs/TASKS.md T6.1, PRD NFR2). Code that the browser or the page calls
// (listeners, observers, timers) goes through `contain`, so an error ends up in the status instead
// of in skribbl.io's console.

/** The text for a caught error: its message, or the value itself. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * `fn`, except that anything it throws goes to `onError`, and the call returns normally. If
 * `onError` throws too, that is dropped: there is nowhere left to report it.
 */
export function contain<A extends unknown[]>(
  fn: (...args: A) => void,
  onError: (error: unknown) => void,
): (...args: A) => void {
  return (...args) => {
    try {
      fn(...args);
    } catch (error) {
      try {
        onError(error);
      } catch {
        // Dropped, see above.
      }
    }
  };
}
