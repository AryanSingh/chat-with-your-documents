import { isValue, isYear, overlaps, type Interval, type Row, type Rule, type Segment, type Wall } from './geometry';

/** Stacked, wrapped column titles can run to many lines. */
const MAX_HEADER_ROWS = 16;

const allBold = (row: Row) => row.segments.every((s) => s.bold);
const beyondFirst = (row: Row, columns: Interval[]) => row.segments.filter((s) => !columns[0] || !overlaps(columns[0], s));
const centre = (i: Interval) => (i.x + i.x1) / 2;

/** The type size most cells of a table are set in; anything clearly smaller is a footnote mark. */
function usualSize(rows: Row[]): number {
  const sizes = rows.flatMap((r) => r.segments.map((s) => s.size)).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 10;
}

const isMark = (s: Segment, size: number) => s.size < 0.85 * size && /^[\d*†‡,]{1,3}$/.test(s.text);

/** How many leading rows of a table are column titles. 0 means we cannot tell. */
export function headerRowCount(rows: Row[], columns: Interval[]): number {
  const first = rows[0];
  if (!first) return 0;
  const size = usualSize(rows);
  const hasValues = (r: Row) => beyondFirst(r, columns).some((s) => isValue(s.text) && !isMark(s, size));
  if (hasValues(first)) return 0;
  // An all-text table needs a visual signal; a numeric one is told apart by its values.
  const data = rows.findIndex(hasValues);
  if (data < 0) return allBold(first) && rows.slice(1).some((r) => !allBold(r)) ? 1 : 0;

  let n = 1;
  for (; n < Math.min(data, 4); n++) {
    const row = rows[n]!;
    const above = rows[n - 1]!;
    const next = rows[n + 1];
    // The first column's own title may sit on a line by itself between the other titles.
    const lonely = beyondFirst(row, columns).length === 0;
    if (lonely && !(next && !hasValues(next) && beyondFirst(next, columns).length > 1)) break;
    if (lonely) continue;
    if (allBold(first) && !allBold(row)) break;
    const continues =
      (allBold(first) && allBold(row)) ||
      row.segments.length > above.segments.length ||
      row.segments.every((s) => isYear(s.text)) ||
      (row.y - above.y <= 1.35 * row.size && beyondFirst(row, columns).length === row.segments.length);
    if (!continues) break;
  }
  // A line with nothing in the label column cannot be a data row, so the titles reach at least that far.
  if (data < MAX_HEADER_ROWS) {
    for (let i = data - 1; i >= n; i--) {
      if (beyondFirst(rows[i]!, columns).length === rows[i]!.segments.length) return i + 1;
    }
  }
  return n;
}

const hits = (columns: Interval[], s: Interval) => columns.flatMap((c, i) => (overlaps(c, s) ? [i] : []));

/** A rule drawn just under a title, and under that title alone, shows exactly what it spans. */
function ruled(columns: Interval[], row: Row, s: Segment, rules: Rule[]): number[] {
  const rule = rules.find(
    (l) =>
      l.y > row.y - 1 &&
      l.y < row.y + 1.6 * s.size &&
      l.x <= centre(s) &&
      l.x1 >= centre(s) &&
      // A rule reaching into the label column separates header from body; it does not mark a group.
      (!columns[0] || l.x > centre(columns[0])) &&
      row.segments.every((other) => other === s || centre(other) < l.x || centre(other) > l.x1),
  );
  if (!rule) return [];
  return columns.flatMap((c, i) => (i > 0 && centre(c) >= rule.x && centre(c) <= rule.x1 ? [i] : []));
}

/** The columns inside the drawn cell around a title, when both of its side walls are there. */
function boxed(columns: Interval[], row: Row, s: Segment, walls: Wall[]): number[] {
  const middle = row.y - 0.3 * s.size;
  const at = walls.filter((w) => w.y <= middle && w.y1 >= middle).map((w) => w.x);
  const left = Math.max(...at.filter((x) => x <= s.x + 1));
  const right = Math.min(...at.filter((x) => x >= s.x1 - 1));
  if (!Number.isFinite(left) || !Number.isFinite(right)) return [];
  return columns.flatMap((c, i) => (centre(c) > left && centre(c) < right ? [i] : []));
}

/** Without a rule: titles usually sit centred over an equal share of the value columns. */
function equalShare(columns: Interval[], segments: Segment[], s: Segment): number[] {
  const values = columns.length - 1;
  if (values % segments.length !== 0) return [];
  const size = values / segments.length;
  const groups = segments.map((_, g) => ({ x: columns[1 + g * size]!.x, x1: columns[(g + 1) * size]!.x1 }));
  if (!groups.every((g, i) => Math.abs(centre(g) - centre(segments[i]!)) <= 0.2 * (g.x1 - g.x))) return [];
  const g = segments.indexOf(s);
  return Array.from({ length: size }, (_, i) => 1 + g * size + i);
}

/** The columns a piece of a title belongs to; 'band' for a label across the table, null if in doubt. */
function targets(columns: Interval[], headerRows: Row[], r: number, s: Segment, page: Lines): number[] | 'band' | null {
  const row = headerRows[r]!;
  const { rules, walls } = page;
  const named = (over: number[]) => headerRows.slice(r + 1).some((b) => b.segments.some((t) => over.some((i) => overlaps(columns[i]!, t))));
  const cell = boxed(columns, row, s, walls);
  if (cell.length === 1) return cell;
  if (cell.length > 1) return named(cell) ? cell.filter((i) => i > 0) : 'band';
  // Left of the first value column is the label column's title.
  if (columns[1] && s.x1 < columns[1].x) return [0];
  const underlined = ruled(columns, row, s, rules);
  if (underlined.length > 1) return underlined;

  const over = hits(columns, s);
  if (over.length === 1) return over;
  if (over.length === 0) {
    const share = r < headerRows.length - 1 ? equalShare(columns, row.segments, s) : [];
    return share.length ? share : null;
  }
  const span = { x: columns[over[0]!]!.x, x1: columns[over.at(-1)!]!.x1 };
  const inside = over.filter((i) => columns[i]!.x <= centre(s) && columns[i]!.x1 >= centre(s));
  // A wide word over one column may brush its neighbours.
  const brushes = over.every((i) => i === inside[0] || Math.min(columns[i]!.x1, s.x1) - Math.max(columns[i]!.x, s.x) < 0.3 * (columns[i]!.x1 - columns[i]!.x));
  if (inside.length === 1 && brushes) return inside;
  // Nothing below it names these columns, so it describes the values (units), not the columns.
  if (!named(over)) return 'band';
  return Math.abs(centre(span) - centre(s)) <= 0.2 * (span.x1 - span.x) ? over : null;
}

const join = (a: string, b: string) => (/\p{Ll}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : `${a} ${b}`);

/**
 * One title per column (the first may be blank), or null whenever the mapping is in doubt.
 * A wrong column name is a wrong answer; no name is only a harder question.
 */
type Lines = { rules: Rule[]; walls: Wall[] };

export function mapHeader(columns: Interval[], headerRows: Row[], body: Row[], page: Lines): string[] | null {
  if (!headerRows.length || columns.length < 2) return null;
  const size = usualSize(body.length ? body : headerRows);
  const titles = columns.map(() => [] as string[]);
  for (const [r, row] of headerRows.entries()) {
    for (const s of row.segments) {
      if (isMark(s, size)) continue;
      const to = targets(columns, headerRows, r, s, page);
      if (to === null) return null;
      if (to !== 'band') for (const i of to) titles[i]!.push(s.text);
    }
  }
  const header = titles.map((t) => (t.length ? t.reduce(join) : ''));
  const used = columns.map((c) => body.some((row) => row.segments.some((s) => overlaps(c, s))));
  if (header.some((title, i) => i > 0 && used[i] && !title)) return null;
  const named = header.filter(Boolean);
  return named.length > 0 && new Set(named).size === named.length ? header : null;
}
