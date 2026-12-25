// The full build (T1.3): every category through the pipeline, written to apps/api/public/data/.
import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import type { CategoryData } from "@autosketch/shared";
import { categoryData, slugify, writeIndex, writeJsonAtomic, type IndexWrite } from "./output";
import { mapPool } from "./pool";
import { backoff, withRetry } from "./retry";
import { rejectionSummary, runCategory, summarize, type CategoryResult } from "./pipeline";
import { withoutRejects } from "./rejects";

export type BuildOptions = {
  /** Categories to build this run, in order. */
  categories: readonly string[];
  /** Every category (categories.txt order); index.json lists those with a data file. */
  allCategories: readonly string[];
  outDir: URL;
  concurrency: number;
  /** Rebuild categories whose data file already exists (otherwise they are skipped). */
  force: boolean;
  /** Keys of the doodles that the user took out (rejects.ts). No file keeps one, skipped or not. */
  rejects?: ReadonlySet<string>;
  /** Retries after a failed first attempt. Default 3. */
  retries?: number;
  /** Wait before retry n. Default `backoff` (2 s, 4 s, 8 s). */
  delayMs?: (retry: number) => number;
  /** Injectable for tests. */
  run?: (category: string) => Promise<CategoryResult>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  log?: (line: string) => void;
};

export type CategoryOutcome =
  /** `rejected`: how many doodles this run took out of the file, or left out of it. */
  | { category: string; status: "skipped"; rejected: number }
  | {
      category: string;
      status: "written";
      result: CategoryResult;
      rejected: number;
      bytes: number;
      attempts: number;
    }
  | { category: string; status: "failed"; error: string; attempts: number };

export type BuildReport = {
  outcomes: CategoryOutcome[];
  /** Categories listed in index.json. */
  indexed: string[];
  /** The index as it now stands, and whether this run rewrote it. */
  index: IndexWrite;
};

export const DEFAULT_RETRIES = 3;

export function categoryFile(outDir: URL, category: string): URL {
  return new URL(`${slugify(category)}.json`, outDir);
}

export async function buildData(options: BuildOptions): Promise<BuildReport> {
  const {
    categories,
    allCategories,
    outDir,
    concurrency,
    force,
    rejects = new Set(),
    retries = DEFAULT_RETRIES,
    delayMs = backoff,
    run = runCategory,
    sleep,
    now = () => new Date(),
    log = console.log,
  } = options;

  await mkdir(outDir, { recursive: true });
  // Leftovers of an interrupted run's atomic writes.
  for (const name of await readdir(outDir)) {
    if (name.endsWith(".tmp")) await rm(new URL(name, outDir));
  }

  let finished = 0;
  const progress = () => `[${++finished}/${categories.length}]`;
  const outcomes = await mapPool(categories, concurrency, async (category) => {
    const file = categoryFile(outDir, category);
    let attempts = 0;
    try {
      if (!force && (await exists(file))) {
        const rejected = await takeOut(file, category, rejects);
        log(
          `${progress()} ${category}: skipped, ${slugify(category)}.json exists (--force rebuilds)` +
            (rejected > 0 ? `; took ${rejected} rejected out of it` : ""),
        );
        return { category, status: "skipped", rejected } as const;
      }
      const result = await withRetry(
        () => {
          attempts++;
          return run(category);
        },
        {
          retries,
          delayMs,
          sleep,
          onRetry: (error, retry, wait) =>
            log(
              `${category}: attempt ${retry} failed (${message(error)}); ` +
                `retrying in ${wait / 1000} s`,
            ),
        },
      );
      const { chosen } = result.selection;
      if (chosen.length === 0) throw new Error("no drawings passed the filters");
      const kept = withoutRejects(category, chosen, rejects);
      const rejected = chosen.length - kept.length;
      const bytes = await writeJsonAtomic(file, categoryData(category, kept));
      const [first = category, ...rest] = summarize(result);
      log(
        [
          `${progress()} ${first}`,
          ...rest,
          `  wrote ${slugify(category)}.json (${bytes} bytes)`,
        ].join("\n"),
      );
      return { category, status: "written", result, rejected, bytes, attempts } as const;
    } catch (error) {
      log(`${progress()} ${category}: FAILED after ${attempts} attempt(s): ${message(error)}`);
      return { category, status: "failed", error: message(error), attempts } as const;
    }
  });

  const indexed: string[] = [];
  for (const category of allCategories) {
    if (await exists(categoryFile(outDir, category))) indexed.push(category);
  }
  const index = await writeIndex(outDir, indexed, now());
  return { outcomes, indexed, index };
}

/**
 * Takes the rejected doodles out of a file that is there, without downloading anything: the file is then
 * what a rebuild would write. How many there were.
 */
async function takeOut(file: URL, category: string, rejects: ReadonlySet<string>): Promise<number> {
  if (![...rejects].some((key) => key.startsWith(`${category}/`))) return 0;
  const data = JSON.parse(await readFile(file, "utf8")) as CategoryData;
  const drawings = withoutRejects(category, data.drawings, rejects);
  const rejected = data.drawings.length - drawings.length;
  if (rejected > 0) await writeJsonAtomic(file, { ...data, drawings });
  return rejected;
}

export type FileSize = { name: string; bytes: number };

/** Sizes of index.json and the data files of `categories`, largest first. */
export async function dataFileSizes(
  outDir: URL,
  categories: readonly string[],
): Promise<FileSize[]> {
  const names = ["index.json", ...categories.map((c) => `${slugify(c)}.json`)];
  const sizes = await Promise.all(
    names.map(async (name) => ({ name, bytes: (await stat(new URL(name, outDir))).size })),
  );
  return sizes.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

/** The end-of-run summary: counts, download size, output size, short files, failures, rejections. */
export function reportLines(
  { outcomes, indexed, index }: BuildReport,
  sizes: readonly FileSize[],
  wallMs: number,
): string[] {
  const written = outcomes.flatMap((o) => (o.status === "written" ? [o] : []));
  const failed = outcomes.flatMap((o) => (o.status === "failed" ? [o] : []));
  const skipped = outcomes.length - written.length - failed.length;
  const rejected = outcomes.flatMap((o) =>
    o.status !== "failed" && o.rejected > 0 ? `${o.category} (${o.rejected})` : [],
  );
  const downloaded = written.reduce((sum, o) => sum + o.result.scan.bytesRead, 0);
  const retried = written.filter((o) => o.attempts > 1);
  const short = written.filter((o) => o.result.selection.chosen.length < 30);
  const total = sizes.reduce((sum, f) => sum + f.bytes, 0);
  const seconds = Math.round(wallMs / 1000);

  return [
    `${outcomes.length} categories in ${Math.floor(seconds / 60)}m ${seconds % 60}s: ` +
      `${written.length} written, ${skipped} skipped (already built), ${failed.length} failed.`,
    `Downloaded ${mb(downloaded)} for the ${written.length} built this run` +
      (retried.length > 0
        ? `; succeeded after retrying: ${retried.map((o) => `${o.category} (${o.attempts} attempts)`).join(", ")}.`
        : "; none needed a retry."),
    `index.json lists ${indexed.length} categories, dataHash ${index.index.dataHash} ` +
      (index.rewritten
        ? "(rewritten)."
        : `(unchanged since ${index.index.generatedAt}, so not rewritten).`),
    `Output: ${sizes.length} files, ${mb(total)}.`,
    `Largest: ${sizes
      .slice(0, 5)
      .map((f) => `${f.name} ${(f.bytes / 1000).toFixed(1)} KB`)
      .join(", ")}.`,
    short.length === 0
      ? "Every category built this run has 30 drawings."
      : `Fewer than 30 drawings: ${short
          .map((o) => `${o.category} (${o.result.selection.chosen.length})`)
          .join(", ")}.`,
    ...(rejected.length === 0 ? [] : [`Rejected doodles taken out: ${rejected.join(", ")}.`]),
    failed.length === 0
      ? "Failed: none."
      : `Failed (${failed.length}; rerun to retry just these):\n` +
        failed.map((o) => `  ${o.category}: ${o.error}`).join("\n"),
    ...rejectionSummary(written.map((o) => o.result)),
  ];
}

function mb(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

async function exists(file: URL): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
