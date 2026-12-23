// Writes data/authors.json: who made each icon of the sets whose licence asks for it, today Game
// Icons (docs/specs/08-icon-source.md §6). Run it again when @iconify-json/game-icons changes, then
// build-data. Downloads the set's repository (3 MB) at a pinned commit.
// Usage: pnpm --filter icons authors
import { fileURLToPath } from "node:url";
import {
  AUTHORS_FILE,
  GAME_ICONS_ARCHIVE,
  GAME_ICONS_COMMIT,
  matchAuthors,
  writeAuthorList,
} from "./src/authors";
import { loadSet } from "./src/sets";
import { readTarGz } from "./src/tar";

async function main(): Promise<void> {
  const response = await fetch(GAME_ICONS_ARCHIVE);
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${GAME_ICONS_ARCHIVE}`);
  const files = readTarGz(Buffer.from(await response.arrayBuffer()));
  const { json } = await loadSet("game-icons");
  const found = matchAuthors(files, json);
  const source = `https://github.com/game-icons/icons/tree/${GAME_ICONS_COMMIT}`;
  await writeAuthorList({ version: 1, sets: { "game-icons": { source, ...found } } });
  console.log(
    `${Object.keys(found.icons).length} icons by ${Object.keys(found.artists).length} artists, ` +
      `in ${fileURLToPath(AUTHORS_FILE)}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
