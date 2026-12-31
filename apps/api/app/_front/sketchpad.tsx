"use client";
// The front page's canvas: draws AutoSketch's own scenes in the visitor's browser, stroke by stroke, on
// our copy of the game's canvas (docs/specs/04-backend-api.md §3). Nothing is sent anywhere.
import {
  alongLine,
  COLOURS,
  drawStroke,
  fillArea,
  paintArea,
  type BrushSize,
  type ColourName,
  type GameCanvas,
  type Point,
} from "@autosketch/shared";
import { useEffect, useRef, useState } from "react";
import styles from "../page.module.css";
import data from "./scenes.json";

/** scripts/recipes/gallery.ts writes them. A step without a `size` is a fill. */
type Step = { colour: ColourName; size?: BrushSize; points: number[] };
export type FrontScene = { word: string; steps: Step[] };
export const SCENES = data as FrontScene[];

const WIDTH = 800;
const HEIGHT = 600;
/** How long a scene takes, apart from its fills and the way from one stroke to the next. */
const STROKES_MS = 5_000;
const FILL_MS = 120;
const LIFT_MS = 25;
/** Long lines are drawn in pieces of this many pixels. */
const PIECE = 14;
/** The blank canvas is seen for a moment. */
const START_MS = 500;

/** What happens on the canvas after `ms`. */
type Move = { ms: number; act: (canvas: GameCanvas) => void };

export function movesOf({ steps }: FrontScene): Move[] {
  const strokes = steps.map(({ points }) => pointsOf(points));
  const total = strokes.reduce((sum, points) => sum + lengthOf(points), 0);
  return steps.flatMap(({ colour, size }, i): Move[] => {
    const points = strokes[i]!;
    const rgb = COLOURS[colour];
    if (size === undefined) {
      const fill = (canvas: GameCanvas) => {
        const area = fillArea(canvas, points[0]!, rgb);
        if (area !== null) paintArea(canvas, area, rgb);
      };
      return [{ ms: FILL_MS, act: fill }];
    }
    const press = { ms: LIFT_MS, act: dab([points[0]!]) };
    return [press, ...points.slice(1).flatMap((to, n) => pieces(points[n]!, to))];

    function dab(piece: Point[]) {
      return (canvas: GameCanvas) => drawStroke(canvas, piece, size!, rgb);
    }

    function pieces(from: Point, to: Point): Move[] {
      return split(from, to).map((piece) => ({
        ms: (lengthOf(piece) / total) * STROKES_MS,
        act: dab(piece),
      }));
    }
  });
}

function pointsOf(flat: readonly number[]): Point[] {
  return Array.from({ length: flat.length / 2 }, (_, i) => ({
    x: flat[i * 2]!,
    y: flat[i * 2 + 1]!,
  }));
}

function lengthOf(points: readonly Point[]): number {
  return points
    .slice(1)
    .reduce((sum, to, i) => sum + Math.hypot(to.x - points[i]!.x, to.y - points[i]!.y), 0);
}

/** The line's own pixels in short pieces, so that they cover exactly what the whole line covers. */
function split(from: Point, to: Point): Point[][] {
  const pixels: Point[] = [];
  alongLine(from, to, (x, y) => pixels.push({ x, y }));
  return Array.from({ length: Math.ceil(pixels.length / PIECE) }, (_, i) =>
    pixels.slice(i * PIECE, (i + 1) * PIECE + 1),
  );
}

export function Sketchpad() {
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState(false);
  const element = useRef<HTMLCanvasElement>(null);
  const scene = SCENES[index]!;

  useEffect(() => {
    const context = element.current?.getContext("2d");
    if (!context) return;
    const image = context.createImageData(WIDTH, HEIGHT);
    image.data.fill(255);
    context.putImageData(image, 0, 0);
    const moves = movesOf(scene);
    // For those who don't want motion, the picture is there at once.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let time = still ? Infinity : -START_MS;
    let last: number | null = null;
    let next = 0;
    const draw = (now: number) => {
      // Not all at once after a pause, such as a hidden tab.
      time += Math.min(50, now - (last ?? now));
      last = now;
      const before = next;
      for (let move = moves[next]; move !== undefined && time >= move.ms; move = moves[++next]) {
        time -= move.ms;
        move.act(image);
      }
      if (next !== before) context.putImageData(image, 0, 0);
      if (next < moves.length) frame = requestAnimationFrame(draw);
      else setDone(true);
    };
    let frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [scene]);

  function another(): void {
    setDone(false);
    setIndex((index + 1) % SCENES.length);
  }

  return (
    <div className={styles.pad}>
      <div className={styles.bar}>
        <p className={styles.guess} aria-live="polite">
          <span>{done ? "The word was" : "Can you guess it?"}</span>{" "}
          {done ? (
            <strong>{scene.word}</strong>
          ) : (
            <strong className={styles.blanks} aria-hidden="true">
              {"_".repeat(scene.word.length)}
            </strong>
          )}
        </p>
        <button type="button" className={styles.another} onClick={another}>
          Draw another
        </button>
      </div>
      <canvas
        ref={element}
        className={styles.canvas}
        width={WIDTH}
        height={HEIGHT}
        role="img"
        aria-label={`AutoSketch draws: ${scene.word}`}
      />
    </div>
  );
}
