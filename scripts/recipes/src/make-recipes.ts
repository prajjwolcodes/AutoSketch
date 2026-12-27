// The recipes by rule of many words at once (docs/specs/11-scene-recipes.md §8b), on several processors:
// every doodle's closed areas have to be measured, which takes one of them about four minutes. This file
// is both sides: `makeRecipes` starts workers that run it again.
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import type { Recipe } from "@autosketch/shared";
import { loadLibrary, type Library } from "./library";
import { makeRules } from "./rules";
import type { Tables } from "./tables";
import { workersFor } from "./workers";

type Answer = { made: [string, Recipe[]][] } | { error: string };

/** Each word's recipes by rule; none for a word that stays an outline. */
export async function makeRecipes(
  words: readonly string[],
  tables: Tables,
  library: Library,
): Promise<Map<string, Recipe[]>> {
  // Words with the same doodles go to the same worker, which then measures them once.
  const groups = new Map<string, string[]>();
  for (const word of words) {
    const key = library.quickdrawOf(word) ?? library.drawingsOf(word)[0]?.id ?? word;
    groups.set(key, [...(groups.get(key) ?? []), word]);
  }
  const waiting = [...groups.values()];
  const made = new Map<string, Recipe[]>();
  const work = () =>
    new Promise<void>((resolve, reject) => {
      const worker = new Worker(fileURLToPath(import.meta.url), {
        execArgv: ["--import", import.meta.resolve("tsx")],
        // Checked once, here, and not by every worker again.
        workerData: tables,
      });
      const finish = (error?: Error) => {
        void worker.terminate();
        if (error === undefined) resolve();
        else reject(error);
      };
      const next = () => {
        const group = waiting.pop();
        if (group === undefined) finish();
        else worker.postMessage(group);
      };
      worker.on("error", finish);
      worker.on("message", (answer: Answer) => {
        if ("error" in answer) return finish(new Error(answer.error));
        for (const [word, recipes] of answer.made) made.set(word, recipes);
        next();
      });
      next();
    });
  await Promise.all(Array.from({ length: workersFor(waiting.length) }, work));
  return made;
}

if (!isMainThread && parentPort !== null) {
  const port = parentPort;
  const rules = makeRules(workerData as Tables, loadLibrary());
  port.on("message", (words: string[]) => {
    let answer: Answer;
    try {
      answer = {
        made: words.map((word) => [word, rules.recipesOf(word).map(({ recipe }) => recipe)]),
      };
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      answer = { error: `${words.join(", ")}: ${why}` };
    }
    port.postMessage(answer);
  });
}
