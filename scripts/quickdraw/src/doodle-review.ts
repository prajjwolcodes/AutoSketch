// Makes the doodle review's page (docs/specs/04-backend-api.md §2a), for a file or for the server, from the
// data files that the API serves.
import { readFile } from "node:fs/promises";
import type { CategoryData } from "@autosketch/shared";
import { categoryFile } from "./build";
import { parseOnly, readCategories } from "./categories";
import { doodlesPage } from "./doodles-page";
import { DATA_DIR } from "./output";
import { PRONE } from "./prone";
import { readRejects } from "./rejects";

/** `only`: "face,fan" for those categories instead of the prone ones. */
export async function makeDoodlesPage(only?: string): Promise<string> {
  const all = await readCategories();
  const asked = parseOnly(only, all)?.map(
    (category) =>
      PRONE.find((one) => one.category === category) ?? { category, why: "Asked for with --only." },
  );
  const sections = await Promise.all(
    (asked ?? PRONE).map(async (prone) => {
      const file = categoryFile(DATA_DIR, prone.category);
      const { drawings } = JSON.parse(await readFile(file, "utf8")) as CategoryData;
      return { ...prone, drawings };
    }),
  );
  const doodles = sections.reduce((sum, { drawings }) => sum + drawings.length, 0);
  console.log(`${doodles} doodles of ${sections.length} categories.`);
  return doodlesPage({
    sections,
    allCategories: all.length,
    rejects: await readRejects(),
    generatedAt: new Date(),
  });
}
