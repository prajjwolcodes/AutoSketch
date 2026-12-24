// Draws the colour review's cards on several processors at once: 4,600 scenes would take one of them
// eight minutes. This file is both sides: `drawCards` starts workers that run it again.
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { drawCard, proposedRules, type Card, type Group } from "./colour-cards";
import { loadLibrary } from "./library";
import { readParts } from "./read";
import type { Tables } from "./tables";
import { thumbnail } from "./thumbnail";

/**
 * Half of the processors, so that the computer stays usable, and 16 at most: each takes 150 MB. For a few
 * cards fewer, because each also takes a second to start.
 */
export const workersFor = (cards: number) =>
  Math.max(1, Math.min(16, Math.floor(availableParallelism() / 2), Math.ceil(cards / 2)));

type Answer = { at: number; card: Card } | { at: number; error: string };

/** The cards in the groups' order. `onCard` is told how many are done. */
export function drawCards(
  groups: readonly Group[],
  tables: Tables,
  onCard: (done: number) => void = () => undefined,
): Promise<Card[]> {
  const cards: Card[] = [];
  const workers: Worker[] = [];
  let [next, done] = [0, 0];
  const drawn = new Promise<void>((resolve, reject) => {
    if (groups.length === 0) return resolve();
    const give = (worker: Worker) => {
      if (next < groups.length) worker.postMessage({ at: next, group: groups[next++] });
    };
    for (let i = 0; i < workersFor(groups.length); i++) {
      const worker = new Worker(fileURLToPath(import.meta.url), {
        execArgv: ["--import", import.meta.resolve("tsx")],
        // Checked once, here, and not by every worker again.
        workerData: tables,
      });
      workers.push(worker);
      worker.on("message", (answer: Answer) => {
        if ("error" in answer) {
          return reject(new Error(`${groups[answer.at]?.words.join(", ")}: ${answer.error}`));
        }
        cards[answer.at] = answer.card;
        onCard(++done);
        if (done === groups.length) resolve();
        else give(worker);
      });
      worker.on("error", reject);
      give(worker);
    }
  });
  return drawn
    .finally(() => Promise.all(workers.map((worker) => worker.terminate())))
    .then(() => cards);
}

if (!isMainThread && parentPort !== null) {
  const port = parentPort;
  const library = loadLibrary();
  const rules = proposedRules(workerData as Tables, library);
  const parts = readParts(library);
  port.on("message", ({ at, group }: { at: number; group: Group }) => {
    let answer: Answer;
    try {
      const toText = (canvas: Parameters<typeof thumbnail>[0]) =>
        thumbnail(canvas).toString("base64");
      answer = { at, card: drawCard(group, rules, library, parts, toText) };
    } catch (error) {
      answer = { at, error: error instanceof Error ? error.message : String(error) };
    }
    port.postMessage(answer);
  });
}
