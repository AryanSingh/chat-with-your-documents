import type { Block, Line } from '../types';
import { isValue, rowBox, rowText, union, type Interval, type Row, type Rule, type Wall } from './geometry';
import { cellsOf, findColumns, joinTitleColumns, fitColumns, splitByColumns } from './grid';
import { headerRowCount, mapHeader } from './header';

export type Table = { columns: Interval[]; header: string[] | null; block: Block };

const multi = (row: Row) => row.segments.length > 1;

/** Text lying within the table's width that is not a full paragraph line. */
function fitsInside(row: Row, x: number, x1: number): boolean {
  const s = row.segments[0]!;
  // Section titles are often set a little to the left of the indented row labels.
  // The last column's text may be a little wider than anything above it.
  return s.x >= x - 3 * s.size && s.x1 <= x1 + 2 * s.size && s.x1 - s.x < 0.6 * (x1 - x);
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
    // Column titles are often set larger than the figures under them, and spaced accordingly.
    if (gap > 4 * Math.max(row.size, rows[i - 1]!.size)) break;
    if (multi(row)) {
      end = i + 1;
      x = Math.min(x, row.segments[0]!.x);
      x1 = Math.max(x1, row.segments.at(-1)!.x1);
    } else if (!fitsInside(row, x, x1) && !titleBetween(row, rows[i + 1])) break;
    else if (end === i && gap <= 1.35 * row.size) end = i + 1;
  }
  return end;
}

/**
 * For each row, the index of the full-width rule above it, when the table is ruled closely enough
 * (at most six lines between rules) for the rules to separate rows.
 */
function ruledBands(rows: Row[], rules: Rule[]): (number | undefined)[] {
  if (!rows.length) return [];
  const x = Math.min(...rows.map((r) => r.segments[0]!.x));
  const x1 = Math.max(...rows.map((r) => r.segments.at(-1)!.x1));
  const widths = new Map<number, number>();
  for (const r of rules) widths.set(Math.round(r.y / 3), (widths.get(Math.round(r.y / 3)) ?? 0) + Math.min(r.x1, x1) - Math.max(r.x, x));
  const full = [...widths].filter(([, w]) => w >= 0.8 * (x1 - x)).map(([y]) => y * 3).sort((a, b) => a - b);
  const bands = rows.map((row) => {
    const at = full.findLastIndex((y) => y < row.y - 0.3 * row.size);
    return at >= 0 && at < full.length - 1 ? at : undefined;
  });
  const size = (band: number) => bands.filter((b) => b === band).length;
  return bands.map((b) => (b !== undefined && size(b) <= 6 ? b : undefined));
}

/** Joins a row into the one above when it can only be the rest of its wrapped cells. */
function mergeWrapped(rows: Row[], cells: (string[] | null)[], rules: Rule[]): { cells: string[] | null; rows: Row[] }[] {
  const lineAbove = ruledBands(rows, rules);
  const gaps = rows.slice(1).map((r, i) => r.y - rows[i]!.y).sort((a, b) => a - b);
  const pitch = gaps[Math.floor(gaps.length * 0.75)] ?? 0;
  const out: { cells: string[] | null; rows: Row[] }[] = [];
  for (const [i, row] of rows.entries()) {
    const own = cells[i]!;
    const above = out.at(-1);
    const gap = above ? row.y - above.rows.at(-1)!.y : Infinity;
    const tight =
      gap < 0.8 * pitch &&
      gap <= 1.45 * row.size &&
      own?.some((c) => !c) &&
      own.every((c, j) => !c || above?.cells?.[j]) &&
      // A new label in the first column is usually a section title; a wrapped one carries on mid-phrase.
      (!own[0] || /^[\p{Ll}(&]/u.test(own[0]));
    // In a table ruled row by row, lines between the same two rules are one row, however they are spaced.
    const boxed = i > 0 && lineAbove[i] !== undefined && lineAbove[i] === lineAbove[i - 1];
    // Never fold two figures into one cell.
    const clash = own?.some((c, j) => isValue(c) && isValue(above?.cells?.[j] ?? ''));
    const wraps = above?.cells && own && !clash && (boxed || (tight && own.every((c) => !c || !isValue(c))));
    if (wraps) {
      above.cells = above.cells!.map((c, j) => (own[j] ? [c, own[j]].filter(Boolean).join(' ') : c));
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
export function buildTable(rows: Row[], page: { rules: Rule[]; walls: Wall[] }, caption: Line[], previous?: Table): Table {
  const { rules } = page;
  const fitted = previous?.header ? fitColumns(previous.columns, rows) : null;
  // Titles carried from the page before are matched to columns by position, so those stay as they are.
  const carriesTitles = fitted !== null && headerRowCount(rows.map((r) => splitByColumns(fitted, r)), fitted) === 0;
  const columns = carriesTitles ? fitted! : joinTitleColumns(fitted ?? findColumns(rows), rows);
  rows = rows.map((r) => splitByColumns(columns, r));
  const headerCount = headerRowCount(rows, columns);
  const headerRows = rows.slice(0, headerCount);
  const body = rows.slice(headerCount);
  let header = mapHeader(columns, headerRows, body, page);
  // Carry titles over only to rows that have none of their own and hold values, like the rows above them.
  if (headerCount === 0 && fitted && rows[0]!.segments.some((s) => isValue(s.text))) header = previous!.header;

  const titleLines = headerRows.map((r) => line([r], r.segments.map((s) => s.text).join(' | ')));
  const lines: Line[] = [];
  const cells = body.map((r) => cellsOf(columns, r));
  for (const group of mergeWrapped(body, cells, rules)) {
    const text = group.cells ? format(group.cells, header) : group.rows.map(rowText).join(' ');
    // A row with an unplaceable cell is written without titles rather than with the wrong ones.
    const fallback = group.rows.flatMap((r) => r.segments.map((s) => s.text)).join(' | ');
    lines.push(line(group.rows, group.cells ? text : fallback));
  }
  // A table carried over a page break brings its caption and titles with it.
  const own = [...caption, ...titleLines];
  const context = !own.length && fitted ? previous!.block.context : own;
  const title = caption.find((l) => /^(table|exhibit|schedule)\b/i.test(l.text))?.text ?? caption.at(-1)?.text ?? (fitted && !own.length ? previous!.block.title : undefined);
  const block: Block = { kind: 'table', lines: lines.length ? lines : own, ...(header ? { header } : {}) };
  if (lines.length && context?.length) block.context = context;
  if (title) block.title = title;
  return { columns, header, block };
}
