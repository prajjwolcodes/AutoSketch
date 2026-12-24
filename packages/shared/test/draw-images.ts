// `pnpm --filter shared test-images`: writes images/<name>.png for every shape in shapes.ts. The
// files are all ours; nobody else's picture is used in the tests.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import pngjs from "pngjs";
import { drawShape, SHAPE_NAMES, SHAPES } from "./shapes.ts";

for (const name of SHAPE_NAMES) {
  const { width, height, data } = drawShape(SHAPES[name]);
  const png = new pngjs.PNG({ width, height });
  png.data.set(Array.from(data));
  const file = join(import.meta.dirname, "images", `${name}.png`);
  const bytes = pngjs.PNG.sync.write(png);
  writeFileSync(file, bytes);
  console.log(`${file}: ${bytes.length} bytes`);
}
