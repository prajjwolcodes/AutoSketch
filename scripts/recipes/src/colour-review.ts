// Makes the colour review's page (docs/specs/11-scene-recipes.md §9a), for a file or for the server.
import { coloursPage } from "./colours-page";
import { groupsOf, proposedRules } from "./colour-cards";
import { drawCards } from "./draw-cards";
import { loadLibrary } from "./library";
import { readRecipes } from "./read";
import { NO_CATEGORY, readTables } from "./tables";

/** `words`: "bat,mouse" for those only. Says on the console how far it is, which takes about a minute. */
export async function makeColoursPage(words?: string): Promise<string> {
  const started = performance.now();
  const library = loadLibrary();
  const tables = readTables(library);
  const rules = proposedRules(tables, library);
  const wanted = words?.split(",").map((word) => word.trim());
  const groups = groupsOf(tables, library, rules).filter(
    (group) => wanted === undefined || group.words.some((word) => wanted.includes(word)),
  );
  // Without a recipe for any of its drawings a word isn't on the page.
  const isNone = (group: (typeof groups)[number]) =>
    library
      .drawingsOf(group.words[0] ?? "")
      .every(({ id }) => rules.lookOf(group.words[0] ?? "", id) === null);
  const none = groups.filter(isNone).flatMap((group) => group.words);
  const shown = groups.filter((group) => !isNone(group));
  console.log(`Drawing ${shown.length} cards…`);
  const step = Math.ceil(shown.length / 5);
  const cards = await drawCards(shown, tables, (done) => {
    if (done % step === 0) console.log(`  ${done} of ${shown.length}`);
  });
  for (const { words, rows } of cards) {
    for (const { skipped } of rows.flatMap(({ pictures }) => pictures)) {
      if (skipped !== "") console.log(`${words[0]}: ${skipped}`);
    }
  }
  const pictures = cards.flatMap(({ rows }) => rows.flatMap((row) => row.pictures)).length;
  const seconds = Math.round((performance.now() - started) / 1000);
  console.log(`${pictures} pictures in ${seconds} s; ${none.length} words stay outlines.`);
  return coloursPage({
    cards,
    categories: [...tables.templates.map(({ name }) => name), NO_CATEGORY],
    none: none.sort(),
    byHand: new Set(readRecipes(library).recipes.map(({ word }) => word)),
    rejects: tables.rejects,
    generatedAt: new Date(),
  });
}
