import { isValue, overlaps, type Interval, type Row, type Segment } from './geometry';

const hits = (columns: Interval[], s: Segment) => columns.flatMap((c, i) => (overlaps(c, s) ? [i] : []));

/** Adds a row's segments to the columns. A segment covering several columns is spanning and changes nothing. */
function extend(columns: Interval[], row: Row): void {
  for (const s of row.segments) {
    const [first, second] = hits(columns, s);
    if (first === undefined) {
      const at = columns.findIndex((c) => c.x > s.x);
      columns.splice(at < 0 ? columns.length : at, 0, { x: s.x, x1: s.x1 });
    } else if (second === undefined) {
      const c = columns[first]!;
      c.x = Math.min(c.x, s.x);
      c.x1 = Math.max(c.x1, s.x1);
    }
  }
}

/** Column positions, learnt from the rows that hold values (headers are often wider or centred). */
export function findColumns(rows: Row[]): Interval[] {
  const data = rows.filter((r) => r.segments.length > 1 && r.segments.some((s, i) => i > 0 && isValue(s.text)));
  const basis = data.length >= 2 ? data : rows.filter((r) => r.segments.length > 1);
  const frequency = new Map<number, number>();
  for (const r of basis) frequency.set(r.segments.length, (frequency.get(r.segments.length) ?? 0) + 1);
  const common = [...frequency].filter(([, n]) => n >= Math.max(2, basis.length / 4)).map(([count]) => count);
  const seed = common.length ? Math.max(...common) : Math.max(...frequency.keys());
  // Rows with the typical number of cells first, so one odd row cannot define the grid.
  const ordered = [...basis].sort(
    (a, b) => Number(b.segments.length === seed) - Number(a.segments.length === seed) || b.segments.length - a.segments.length,
  );
  const columns: Interval[] = [];
  for (const row of ordered) extend(columns, row);
  // Sparse columns may appear only in rows without values elsewhere.
  for (const row of rows) {
    for (const s of row.segments) {
      if (row.segments.length > 1 && data.length >= 2 && !data.includes(row) && isValue(s.text) && !hits(columns, s).length) {
        extend(columns, { ...row, segments: [s] });
      }
    }
  }
  return columns;
}

/** Cuts a segment back apart where its runs fall into different columns. */
export function splitByColumns(columns: Interval[], row: Row): Row {
  const segments = row.segments.flatMap((s) => {
    if (!s.parts || s.parts.length < 2 || hits(columns, s).length < 2) return [s];
    const columnsHit = s.parts.map((p) => hits(columns, p));
    const separate = columnsHit.every((h) => h.length === 1) && new Set(columnsHit.map((h) => h[0])).size === s.parts.length;
    return separate ? s.parts : [s];
  });
  return { ...row, segments };
}

/** Cell text per column, or null if some segment does not belong to exactly one column. */
export function cellsOf(columns: Interval[], row: Row): string[] | null {
  const cells = columns.map(() => '');
  for (const s of row.segments) {
    const [first, second] = hits(columns, s);
    if (first === undefined || second !== undefined) return null;
    cells[first] = cells[first] ? `${cells[first]} ${s.text}` : s.text;
  }
  return cells;
}

/** The previous page's columns widened by these rows, or null if the rows do not sit on that grid. */
export function fitColumns(previous: Interval[], rows: Row[]): Interval[] | null {
  const columns = previous.map((c) => ({ ...c }));
  for (const row of rows) {
    if (row.segments.some((s) => hits(columns, s).length !== 1)) return null;
    extend(columns, row);
  }
  return columns;
}

/**
 * Titles centred over right-aligned figures can make a column of their own beside the figures'.
 * A column no figure falls in, touching one that has figures, is part of that one.
 */
export function joinTitleColumns(columns: Interval[], rows: Row[]): Interval[] {
  const data = rows.filter((r) => r.segments.some((s, i) => i > 0 && isValue(s.text)));
  if (data.length < 2) return columns;
  const size = Math.max(...data.map((r) => r.size));
  // Footnote marks in the titles are numbers too, but small ones.
  const isFigure = (s: Segment) => isValue(s.text) && s.size >= 0.85 * size;
  const used = columns.map((c) => data.some((r) => r.segments.some((s) => isFigure(s) && (s.x + s.x1) / 2 > c.x && (s.x + s.x1) / 2 < c.x1)));
  const out = columns.map((c) => ({ ...c }));
  for (let i = out.length - 1; i > 0; i--) {
    const left = i - 1;
    if (used[i] === used[left] || left === 0 || out[i]!.x - out[left]!.x1 > 0.3 * size) continue;
    out.splice(left, 2, { x: out[left]!.x, x1: out[i]!.x1 });
    used.splice(left, 2, true);
  }
  return out;
}
