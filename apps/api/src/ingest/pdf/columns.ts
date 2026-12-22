import type { Row, Segment } from './geometry';

const words = (s: Segment) => s.text.split(/\s+/).length;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Both sides must look like flowing text of similar width, otherwise this is a table, not a layout. */
function isProse(left: Segment[], right: Segment[]): boolean {
  const flowing = (side: Segment[]) => side.length >= 8 && side.filter((s) => words(s) >= 4).length >= 0.6 * side.length;
  if (!flowing(left) || !flowing(right)) return false;
  const a = median(left.map((s) => s.x1 - s.x));
  const b = median(right.map((s) => s.x1 - s.x));
  return Math.min(a, b) >= 0.75 * Math.max(a, b);
}

function findGutter(rows: Row[], lo: number, hi: number): number | null {
  const segments = rows.flatMap((r) => r.segments);
  let best: { x: number; crossing: number } | null = null;
  for (let x = lo + 0.35 * (hi - lo); x <= lo + 0.65 * (hi - lo); x += 3) {
    const crossing = segments.filter((s) => s.x < x && s.x1 > x).length;
    if (!best || crossing < best.crossing) best = { x, crossing };
  }
  if (!best || best.crossing > 0.2 * segments.length) return null;
  const { x } = best;
  return isProse(segments.filter((s) => s.x1 <= x), segments.filter((s) => s.x >= x)) ? x : null;
}

/**
 * Splits a page into lists of rows in reading order. Full-width rows separate bands;
 * within a band the left column is read completely before the right one.
 */
export function splitColumns(rows: Row[], lo: number, hi: number, depth = 0): Row[][] {
  const gutter = depth < 2 ? findGutter(rows, lo, hi) : null;
  if (gutter === null) return rows.length ? [rows] : [];
  const out: Row[][] = [];
  let full: Row[] = [];
  let left: Row[] = [];
  let right: Row[] = [];
  const flushBand = () => {
    out.push(...splitColumns(left, lo, gutter, depth + 1), ...splitColumns(right, gutter, hi, depth + 1));
    left = [];
    right = [];
  };
  const flushFull = () => {
    if (full.length) out.push(full);
    full = [];
  };
  for (const row of rows) {
    if (row.segments.some((s) => s.x < gutter && s.x1 > gutter)) {
      flushBand();
      full.push(row);
      continue;
    }
    flushFull();
    const l = row.segments.filter((s) => s.x1 <= gutter);
    const r = row.segments.filter((s) => s.x >= gutter);
    if (l.length) left.push({ ...row, segments: l });
    if (r.length) right.push({ ...row, segments: r });
  }
  flushBand();
  flushFull();
  return out;
}
