import type { Block, Line } from '../types';
import { isValue, rowBox, rowText, union, type Interval, type Row, type Rule } from './geometry';
import { cellsOf, findColumns, fitColumns, splitByColumns } from './grid';
import { headerRowCount, mapHeader } from './header';

export type Table = { columns: Interval[]; header: string[] | null; block: Block };

const multi = (row: Row) => row.segments.length > 1;

/** Text lying within the table's width that is not a full paragraph line. */
function fitsInside(row: Row, x: number, x1: number): boolean {
  const s = row.segments[0]!;
  // Section titles are often set a little to the left of the indented row labels.
  return s.x >= x - 3 * s.size && s.x1 <= x1 + 2 && s.x1 - s.x < 0.6 * (x1 - x);
}

/** A short line set tightly above a row of cells: a column title on a line of its own. */
function titleBetween(row: Row, next: Row | undefined): boolean {
  if (!next || !multi(next) || next.y - row.y > 1.5 * next.size) return false;
  const s = row.segments[0]!;
  return s.x1 - s.x < 0.5 * (next.segments.at(-1)!.x1 - next.segments[0]!.x) && next.segments.every((n) => !isValue(n.text));
}

/**
 * The end (exclusive) of the table starting at `start`: rows with several cells, plus lone
 * labels and wrapped lines between or just under them.
 */
export function tableEnd(rows: Row[], start: number): number {
  let end = start + 1;
  let x = Math.min(...rows[start]!.segments.map((s) => s.x));
  let x1 = Math.max(...rows[start]!.segments.map((s) => s.x1));
  for (let i = start + 1; i < rows.length; i++) {
    const row = rows[i]!;
    const gap = row.y - rows[i - 1]!.y;
    if (gap > 4 * row.size) break;
    if (multi(row)) {
      end = i + 1;
      x = Math.min(x, row.segments[0]!.x);
      x1 = Math.max(x1, row.segments.at(-1)!.x1);
    } else if (!fitsInside(row, x, x1) && !titleBetween(row, rows[i + 1])) break;
    else if (end === i && gap <= 1.35 * row.size) end = i + 1;
  }
  return end;
}

/** Joins a row into the one above when it can only be the rest of its wrapped cells. */
function mergeWrapped(rows: Row[], cells: (string[] | null)[]): { cells: string[] | null; rows: Row[] }[] {
  const gaps = rows.slice(1).map((r, i) => r.y - rows[i]!.y).sort((a, b) => a - b);
  const pitch = gaps[Math.floor(gaps.length * 0.75)] ?? 0;
  const out: { cells: string[] | null; rows: Row[] }[] = [];
  for (const [i, row] of rows.entries()) {
    const own = cells[i]!;
    const above = out.at(-1);
    const gap = above ? row.y - above.rows.at(-1)!.y : Infinity;
    const wraps =
      above?.cells &&
      own &&
      gap < 0.8 * pitch &&
      gap <= 1.45 * row.size &&
      own.some((c) => !c) &&
      own.every((c, j) => !c || (above.cells![j] && !isValue(c))) &&
      // A new label in the first column is usually a section title; a wrapped one carries on mid-phrase.
      (!own[0] || /^[\p{Ll}(&]/u.test(own[0]));
    if (wraps) {
      above.cells = above.cells!.map((c, j) => (own[j] ? `${c} ${own[j]}` : c));
      above.rows.push(row);
    } else out.push({ cells: own, rows: [row] });
  }
  return out;
}

/** A lone first cell is a label or section title inside the table, so it is kept as written. */
const format = (cells: string[], header: string[] | null) =>
  header && cells.slice(1).some(Boolean)
    ? cells.flatMap((c, i) => (c ? [header[i] ? `${header[i]}: ${c}` : c] : [])).join(' | ')
    : cells.join(' | ').replace(/(?: \| )+$/, '');

const line = (rows: Row[], text: string): Line => ({ page: rows[0]!.page, text, bbox: rows.map(rowBox).reduce(union) });

/** Builds a table block. `previous` is a table that ended on the page before and may carry on here. */
export function buildTable(rows: Row[], rules: Rule[], previous?: Table): Table {
  const fitted = previous?.header ? fitColumns(previous.columns, rows) : null;
  const columns = fitted ?? findColumns(rows);
  rows = rows.map((r) => splitByColumns(columns, r));
  const headerCount = headerRowCount(rows, columns);
  const headerRows = rows.slice(0, headerCount);
  const body = rows.slice(headerCount);
  let header = mapHeader(columns, headerRows, body, rules);
  // Carry titles over only to rows that have none of their own and hold values, like the rows above them.
  if (headerCount === 0 && fitted && rows[0]!.segments.some((s) => isValue(s.text))) header = previous!.header;

  const lines = headerRows.map((r) => line([r], r.segments.map((s) => s.text).join(' | ')));
  const cells = body.map((r) => cellsOf(columns, r));
  for (const group of mergeWrapped(body, cells)) {
    const text = group.cells ? format(group.cells, header) : group.rows.map(rowText).join(' ');
    // A row with an unplaceable cell is written without titles rather than with the wrong ones.
    const fallback = group.rows.flatMap((r) => r.segments.map((s) => s.text)).join(' | ');
    lines.push(line(group.rows, group.cells ? text : fallback));
  }
  return { columns, header, block: { kind: 'table', lines, ...(header ? { header } : {}) } };
}
