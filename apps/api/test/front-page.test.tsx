// The front page (spec 04 §3): what it says and links to, and that its drawings come out as they should.
import {
  blankCanvas,
  COLOURS,
  drawStroke,
  fillArea,
  MAX_FILL_SHARE,
  paintArea,
  type Point,
} from "@autosketch/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { movesOf, SCENES } from "../app/_front/sketchpad";
import FrontPage, { metadata } from "../app/page";
import { config } from "../proxy";

const html = renderToStaticMarkup(<FrontPage />);
const text = html
  .replace(/<[^>]+>/g, " ")
  .replaceAll("&#x27;", "'")
  .replace(/\s+/g, " ");
const links = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(([, href]) => href);

describe("front page", () => {
  it("says what it is, for which browsers, and that it is free", () => {
    expect(metadata.title).toContain("AutoSketch");
    expect(text).toContain("AutoSketch draws your skribbl.io word for you");
    expect(text).toContain("It's free, and works in Chrome, Edge and Brave.");
  });

  it("leads to the newest release, the code and the privacy page", () => {
    expect(links).toContain("https://github.com/prajjwolcodes/AutoSketch/releases/latest");
    expect(links).toContain("https://github.com/prajjwolcodes/AutoSketch");
    expect(links).toContain("/privacy");
  });

  it("warns about bots, and has the credits", () => {
    expect(text).toContain(
      "Other players can vote to kick, and report, players they think are bots.",
    );
    expect(links).toContain("https://github.com/googlecreativelab/quickdraw-dataset");
    expect(links).toContain("https://creativecommons.org/licenses/by/4.0/");
    expect(links).toContain("/data/icons/NOTICE.txt");
    expect(text).toContain("AutoSketch is not affiliated with skribbl.io or Google.");
  });

  it("doesn't give the first word away in what is seen", () => {
    expect(text).toContain(`Can you guess it? ${"_".repeat(SCENES[0]!.word.length)}`);
    expect(text).not.toContain(SCENES[0]!.word);
  });

  it("is outside the proxy, so it is never rate-limited", () => {
    expect(config.matcher).toBe("/api/:path*");
  });
});

describe("the drawings", () => {
  it.each(SCENES.map((scene) => [scene.word, scene] as const))(
    "%s: piece by piece it becomes the same picture, and no fill runs out",
    (_, scene) => {
      const whole = blankCanvas(800, 600);
      scene.steps.forEach(({ colour, size, points }, i) => {
        const rgb = COLOURS[colour];
        const path: Point[] = [];
        for (let n = 0; n < points.length; n += 2) path.push({ x: points[n]!, y: points[n + 1]! });
        if (size !== undefined) return drawStroke(whole, path, size, rgb);
        const area = fillArea(whole, path[0]!, rgb);
        expect(area).not.toBeNull();
        if (i > 0 && !(area!.touchesEdge && area!.maxY === 599)) {
          expect(area!.area / (800 * 600)).toBeLessThanOrEqual(MAX_FILL_SHARE);
        }
        paintArea(whole, area!, rgb);
      });

      const live = blankCanvas(800, 600);
      const moves = movesOf(scene);
      for (const { act } of moves) act(live);
      expect(Buffer.from(live.data).equals(Buffer.from(whole.data))).toBe(true);

      // Not over in a moment, and nobody waits long.
      const seconds = moves.reduce((sum, { ms }) => sum + ms, 0) / 1000;
      expect(seconds).toBeGreaterThan(4);
      expect(seconds).toBeLessThan(12);
    },
  );
});
