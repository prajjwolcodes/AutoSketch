// The public skribbl.io English word list the coverage report measures against (docs/reports/
// coverage-m8.md, "The word list"). Not committed: it is downloaded at a pinned revision, checked
// against its SHA-256 and cached in out/ (gitignored).
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

/**
 * MrDiamond64's "Skribbl.io Protocol" gist, words.txt, revision of 2026-10-24. It is written by a
 * tool that dumps the game's word list (Skribblers/skribbl.io-word-dumper). Every one of the 17
 * words the game offered us in live runs (2026-12-21/22) is in it.
 */
export const WORD_LIST = {
  url: "https://gist.githubusercontent.com/MrDiamond64/b2081f2cb4ca6d11e848edaeb5ae1814/raw/4f46235f819cc4733ae9f0b6030bfd0590268d6e/words.txt",
  sha256: "37cafbfd13aa174c37847f8d223809ce641720256c5faf48038e993fc1d3b94c",
  revision: "4f46235f819cc4733ae9f0b6030bfd0590268d6e (2026-10-24)",
} as const;

const CACHE = new URL("../out/skribbl-words.txt", import.meta.url);

/** The list's words, trimmed, blank lines dropped, in file order. Downloads it on first use. */
export async function readWordList(fetchImpl: typeof fetch = fetch): Promise<string[]> {
  let text: string;
  try {
    text = await readFile(CACHE, "utf8");
    if (sha256(text) !== WORD_LIST.sha256) throw new Error("cached copy changed");
  } catch {
    const response = await fetchImpl(WORD_LIST.url);
    if (!response.ok) throw new Error(`word list: HTTP ${response.status} from ${WORD_LIST.url}`);
    text = await response.text();
    if (sha256(text) !== WORD_LIST.sha256) {
      throw new Error(`word list: SHA-256 ${sha256(text)} is not the pinned ${WORD_LIST.sha256}`);
    }
    await mkdir(new URL("./", CACHE), { recursive: true });
    await writeFile(CACHE, text);
  }
  return parseWordList(text);
}

export function parseWordList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
