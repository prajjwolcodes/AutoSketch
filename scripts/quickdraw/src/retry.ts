// Retrying a category whose download failed (T1.3).

export type RetryOptions = {
  /** Retries after the first attempt (so at most `retries + 1` attempts). */
  retries: number;
  /** Wait before retry `n` (1-based). */
  delayMs: (retry: number) => number;
  /** Called before each wait; for logging. */
  onRetry?: (error: unknown, retry: number, delayMs: number) => void;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
};

/** Exponential backoff: 2 s, 4 s, 8 s, … */
export const backoff = (retry: number): number => 2000 * 2 ** (retry - 1);

/** Runs `task`; if it throws, waits and runs it again, up to `retries` more times. */
export async function withRetry<T>(
  task: () => Promise<T>,
  { retries, delayMs, onRetry, sleep = defaultSleep }: RetryOptions,
): Promise<T> {
  for (let retry = 0; ; retry++) {
    try {
      return await task();
    } catch (error) {
      if (retry >= retries) throw error;
      const wait = delayMs(retry + 1);
      onRetry?.(error, retry + 1, wait);
      await sleep(wait);
    }
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
