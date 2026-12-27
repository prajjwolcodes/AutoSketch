// How many processors the scripts of this package use at once.
import { availableParallelism } from "node:os";

/**
 * Half of the processors, so that the computer stays usable, and 16 at most: each takes 150 MB. For a few
 * pieces of work fewer, because each also takes a second to start.
 */
export const workersFor = (pieces: number) =>
  Math.max(1, Math.min(16, Math.floor(availableParallelism() / 2), Math.ceil(pieces / 2)));
