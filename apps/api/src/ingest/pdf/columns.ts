import { isValue, type Row, type Segment } from './geometry';

const words = (s: Segment) => s.text.split(/\s+/).length;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

const mostlyWords = (wordy: number, all: number) => wordy >= 0.6 * all;

/** Both sides must look like flowing text of similar width, otherwise this is a table, not a layout. */
function isProse(left: Segment[], right: Segment[]): boolean {
  const wordy = (side: Segment[]) => mostlyWords(side.filter((s) => words(s) >= 4).length, side.length);
  // A few lines are only columns of prose if their sentences run on from line to line; table cells do not.
  const runsOn = (side: Segment[]) =>
    side.filter((s, i) => i > 0 && !/[.!?:;]$/.test(side[i - 1]!.text) && /^\p{Ll}/u.test(s.text)).length >= 0.5 * (side.length - 1);
  const flowing = (side: Segment[]) =>
    wordy(side) && (side.length >= 8 || (side.length >= 3 && !side.some((s) => isValue(s.text)) && runsOn(side)));
  if (!flowing(left) || !flowing(right)) return false;
  const a = median(left.map((s) => s.x1 - s.x));
  const b = median(right.map((s) => s.x1 - s.x));
  return Math.min(a, b) >= 0.75 * Math.max(a, b);
}

type Region = { x: number; from: number; to: number };

const crosses = (row: Row, x: number) => row.segments.some((s) => s.x < x && s.x1 > x);

/** Indices where a stretch of rows may begin or end: the edges of the run and its wider vertical gaps. */
function breaks(rows: Row[], from: number, to: number): number[] {
  const inner = [];
  for (let i = from + 1; i < to; i++) if (rows[i]!.y - rows[i - 1]!.y > 1.6 * rows[i]!.size) inner.push(i);
  return [from, ...inner, to];
}

/** Running totals of segments, and of wordy ones, on each side of x, to rule out most stretches cheaply. */
function sideTotals(rows: Row[], x: number, wordy: ReadonlyMap<Segment, boolean>) {
  const totals = [[0, 0, 0, 0]];
  for (const row of rows) {
    const next = [...totals.at(-1)!];
    for (const s of row.segments) {
      const side = s.x1 <= x ? 0 : s.x >= x ? 2 : -1;
      if (side < 0) continue;
      next[side]! += 1;
      if (wordy.get(s)) next[side + 1]! += 1;
    }
    totals.push(next);
  }
  return (from: number, to: number) => {
    const [left, leftWordy, right, rightWordy] = totals[to]!.map((n, i) => n - totals[from]![i]!) as [number, number, number, number];
    return left >= 3 && right >= 3 && mostlyWords(leftWordy, left) && mostlyWords(rightWordy, right);
  };
}

/** The longest stretch of consecutive rows that reads as two columns, over all likely gutter positions. */
function findRegion(rows: Row[], lo: number, hi: number): Region | null {
  let best: Region | null = null;
  const size = () => (best ? best.to - best.from : 0);
  const all = rows.flatMap((r) => r.segments);
  const wordy = new Map(all.map((s) => [s, words(s) >= 4]));
  let tried: number | undefined;
  for (let x = lo + 0.35 * (hi - lo); x <= lo + 0.65 * (hi - lo); x += 3) {
    // With no edge in between, this gutter divides the page exactly as the last one did.
    const before = tried;
    tried = x;
    if (before !== undefined && !all.some((s) => (s.x >= before && s.x < x) || (s.x1 > before && s.x1 <= x))) continue;
    const mayBeProse = sideTotals(rows, x, wordy);
    let start = 0;
    for (let end = 0; end <= rows.length; end++) {
      if (end < rows.length && !crosses(rows[end]!, x)) continue;
      // A form or table above the columns need not cross the gutter, so also try parts of the run.
      const edges = breaks(rows, start, end);
      for (const from of edges) {
        for (const to of edges) {
          if (to - from <= size() || !mayBeProse(from, to)) continue;
          const segments = rows.slice(from, to).flatMap((r) => r.segments);
          if (isProse(segments.filter((s) => s.x1 <= x), segments.filter((s) => s.x >= x))) best = { x, from, to };
        }
      }
      start = end + 1;
    }
  }
  return best;
}

/**
 * Splits a page into lists of rows in reading order. Full-width rows separate regions;
 * within a two-column region the left column is read completely before the right one.
 */
export function splitColumns(rows: Row[], lo: number, hi: number, depth = 0): Row[][] {
  const region = depth < 3 ? findRegion(rows, lo, hi) : null;
  if (!region) return rows.length ? [rows] : [];
  const { x, from, to } = region;
  const side = (keep: (s: Segment) => boolean) =>
    rows.slice(from, to).flatMap((r) => {
      const segments = r.segments.filter(keep);
      return segments.length ? [{ ...r, segments }] : [];
    });
  return [
    ...splitColumns(rows.slice(0, from), lo, hi, depth + 1),
    ...splitColumns(side((s) => s.x1 <= x), lo, x, depth + 1),
    ...splitColumns(side((s) => s.x >= x), x, hi, depth + 1),
    ...splitColumns(rows.slice(to), lo, hi, depth + 1),
  ];
}
