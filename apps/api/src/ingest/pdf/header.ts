import { isValue, isYear, overlaps, type Interval, type Row, type Rule, type Segment } from './geometry';

const allBold = (row: Row) => row.segments.every((s) => s.bold);
const beyondFirst = (row: Row, columns: Interval[]) => row.segments.filter((s) => !columns[0] || !overlaps(columns[0], s));

/** How many leading rows of a table are column titles. 0 means we cannot tell. */
export function headerRowCount(rows: Row[], columns: Interval[]): number {
  const first = rows[0];
  if (!first) return 0;
  const hasValues = (r: Row) => beyondFirst(r, columns).some((s) => isValue(s.text));
  if (hasValues(first)) return 0;
  // An all-text table needs a visual signal; a numeric one is told apart by its values.
  const numeric = rows.some(hasValues);
  if (!numeric) return allBold(first) && rows.slice(1).some((r) => !allBold(r)) ? 1 : 0;

  let n = 1;
  for (; n < Math.min(rows.length, 4); n++) {
    const row = rows[n]!;
    const above = rows[n - 1]!;
    const next = rows[n + 1];
    // The first column's own title may sit on a line by itself between the other titles.
    const lonely = beyondFirst(row, columns).length === 0;
    if (hasValues(row) || (lonely && !(next && !hasValues(next) && beyondFirst(next, columns).length > 1))) break;
    if (lonely) continue;
    if (allBold(first) && !allBold(row)) break;
    const continues =
      (allBold(first) && allBold(row)) ||
      row.segments.length > above.segments.length ||
      row.segments.every((s) => isYear(s.text)) ||
      (row.y - above.y <= 1.35 * row.size && beyondFirst(row, columns).length === row.segments.length);
    if (!continues) break;
  }
  return n;
}

const centre = (i: Interval) => (i.x + i.x1) / 2;

/**
 * A rule drawn between a title and the row below, under that title alone, shows exactly what it spans.
 */
function ruled(columns: Interval[], row: Row, below: Row, s: Segment, rules: Rule[]): number[] {
  const rule = rules.find(
    (l) =>
      l.y > row.y - 1 &&
      l.y < below.y - 0.5 * below.size &&
      l.x <= centre(s) &&
      l.x1 >= centre(s) &&
      row.segments.every((other) => other === s || centre(other) < l.x || centre(other) > l.x1),
  );
  if (!rule) return [];
  return columns.flatMap((c, i) => (i > 0 && centre(c) >= rule.x && centre(c) <= rule.x1 ? [i] : []));
}

/** Columns a title above the lowest header row stands for. */
function spanned(columns: Interval[], segments: Segment[], s: Segment): number[] {
  // A group title is usually centred over an equal share of the value columns, and narrower than it.
  const values = columns.length - 1;
  if (values % segments.length === 0) {
    const size = values / segments.length;
    const groups = segments.map((_, g) => ({ x: columns[1 + g * size]!.x, x1: columns[(g + 1) * size]!.x1 }));
    const centred = groups.every((g, i) => Math.abs(centre(g) - centre(segments[i]!)) <= 0.2 * (g.x1 - g.x));
    if (centred) {
      const g = segments.indexOf(s);
      return Array.from({ length: size }, (_, i) => 1 + g * size + i);
    }
  }
  return columns.flatMap((c, i) => (overlaps(c, s) ? [i] : []));
}

/**
 * One title per column (the first may be blank), or null whenever the mapping is in doubt.
 * A wrong column name is a wrong answer; no name is only a harder question.
 */
export function mapHeader(columns: Interval[], headerRows: Row[], body: Row[], rules: Rule[]): string[] | null {
  if (!headerRows.length || columns.length < 2) return null;
  const titles = columns.map(() => [] as string[]);
  // The row naming the most columns; rows above it may group them, rows below only finish wrapped names.
  const most = Math.max(...headerRows.map((r) => r.segments.length));
  const leaf = headerRows.findIndex((r) => r.segments.length === most);
  for (const [r, row] of headerRows.entries()) {
    const above = r < leaf;
    const grouped = above && row.segments.length < most;
    for (const s of row.segments) {
      const direct = columns.flatMap((c, i) => (overlaps(c, s) ? [i] : []));
      const underlined = above ? ruled(columns, row, headerRows[leaf]!, s, rules) : [];
      const targets = underlined.length ? underlined : grouped ? spanned(columns, row.segments, s) : direct;
      if (targets.length === 0 || (!grouped && !underlined.length && targets.length > 1)) return null;
      for (const i of targets) titles[i]!.push(s.text);
    }
  }
  const header = titles.map((t) => t.join(' '));
  const used = columns.map((c) => body.some((row) => row.segments.some((s) => overlaps(c, s))));
  if (header.some((title, i) => i > 0 && used[i] && !title)) return null;
  const named = header.filter(Boolean);
  return named.length > 0 && new Set(named).size === named.length ? header : null;
}
