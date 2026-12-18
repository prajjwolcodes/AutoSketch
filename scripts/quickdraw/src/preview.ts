// HTML preview of each category's chosen drawings, for checking the pipeline by eye.
import type { Stroke } from "@autosketch/shared";
import type { DrawingSize } from "./filter";
import type { CategoryStats } from "./score";
import type { GroupSlots } from "./select";

export type PreviewDrawing = { id: string; drawing: Stroke[]; size: DrawingSize; score: number };

export type PreviewSection = {
  category: string;
  stats: CategoryStats | null;
  eligible: number;
  method: string;
  /** Slots per stroke count (empty for the top-score fallback). */
  groups: readonly GroupSlots[];
  drawings: readonly PreviewDrawing[];
};

const COLUMNS = 6;

/** A self-contained HTML page: per category, a 6-column grid of its drawings as inline SVG. */
export function renderPreview(sections: readonly PreviewSection[], generatedAt: Date): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>AutoSketch: Quick, Draw! selection preview</title>
<style>
  body { font: 14px/1.4 system-ui, sans-serif; margin: 24px; color: #111; background: #fff; }
  h2 { margin: 32px 0 4px; }
  .meta { color: #555; margin: 0 0 12px; }
  .grid { display: grid; grid-template-columns: repeat(${COLUMNS}, minmax(0, 1fr)); gap: 8px; max-width: 1100px; }
  figure { margin: 0; border: 1px solid #ddd; border-radius: 4px; padding: 6px; }
  svg { display: block; width: 100%; height: auto; aspect-ratio: 1; background: #fafafa; }
  figcaption { font-size: 12px; text-align: center; margin-top: 4px; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<h1>Quick, Draw! selection preview</h1>
<p class="meta">Generated ${escapeHtml(generatedAt.toISOString())}. Each category's chosen drawings
(docs/specs/04-backend-api.md §2 step 5), sorted by stroke count, then score.
Drawings: Quick, Draw! by Google Creative Lab, CC BY 4.0.</p>
${sections.map(renderSection).join("\n")}
</body>
</html>
`;
}

function renderSection({
  category,
  stats,
  eligible,
  method,
  groups,
  drawings,
}: PreviewSection): string {
  const sorted = [...drawings].sort((a, b) => a.size.strokes - b.size.strokes || b.score - a.score);
  const statsText =
    stats === null
      ? "no candidates"
      : `strokes median ${stats.strokes.median} (IQR ${stats.strokes.iqr}) · ` +
        `points median ${stats.points.median} (IQR ${stats.points.iqr})`;
  const slotsText =
    groups.length === 0
      ? ""
      : `\n<p class="meta">Slots per stroke count (of eligible): ` +
        groups.map((g) => `${g.strokes}: ${g.slots} (${g.eligible})`).join(" · ") +
        `</p>`;
  return `<section>
<h2>${escapeHtml(category)}</h2>
<p class="meta">${drawings.length} chosen by ${escapeHtml(method)} · ${eligible} eligible · ${statsText}</p>${slotsText}
<div class="grid">
${sorted.map(renderDrawing).join("\n")}
</div>
</section>`;
}

function renderDrawing({ id, drawing, size, score }: PreviewDrawing): string {
  const label = `${size.strokes} strokes · ${size.points} pts · ${score.toFixed(2)}`;
  const polylines = drawing.map(([xs, ys]) => {
    const points = xs.map((x, i) => `${x},${ys[i] ?? 0}`);
    // A one-point stroke (a dot) needs a second point to be drawn at all.
    if (points.length === 1) points.push(points[0]!);
    return (
      `<polyline points="${points.join(" ")}" fill="none" stroke="#000" stroke-width="2" ` +
      `stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
    );
  });
  return (
    `<figure><svg viewBox="0 0 256 256" role="img" aria-label="${escapeHtml(`key_id ${id}`)}">` +
    `${polylines.join("")}</svg><figcaption>${escapeHtml(label)}</figcaption></figure>`
  );
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
