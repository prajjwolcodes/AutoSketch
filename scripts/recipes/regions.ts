// Prints the closed areas of a word's drawings, before its recipe is written (spec 11 §8a).
// Usage: pnpm --filter recipes regions --words=cat,house [--drawings=0,3 | --first=3] [--floats] [--ground=grass]
import { parseArgs } from "node:util";
import { GROUNDS } from "@autosketch/shared";
import { describe } from "./src/describe";
import { loadLibrary } from "./src/library";

const { values } = parseArgs({
  options: {
    words: { type: "string" },
    drawings: { type: "string" },
    first: { type: "string", default: "3" },
    floats: { type: "boolean", default: false },
    ground: { type: "string", default: "grass" },
  },
});
const ground = GROUNDS.find((name) => name === values.ground);
if (values.words === undefined || ground === undefined) {
  throw new Error(`Give --words=a,b, and a --ground of ${GROUNDS.join(", ")}`);
}
const only = values.drawings?.split(",").map(Number);
const library = loadLibrary();
for (const word of values.words.split(",").map((one) => one.trim())) {
  const drawings = library.drawingsOf(word);
  console.log(`${word}: ${drawings.length === 0 ? "no drawing" : `${drawings.length} drawings`}`);
  drawings.forEach((drawing, i) => {
    if (only === undefined ? i < Number(values.first) : only.includes(i)) {
      console.log(describe(drawing, i, { ground, floats: values.floats }));
    }
  });
}
