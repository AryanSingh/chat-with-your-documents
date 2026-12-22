import type { Block, Line } from '../types';
import { splitColumns } from './columns';
import type { Page } from './furniture';
import { rowBox, rowText, type Row } from './geometry';
import { buildTable, tableEnd, type Table } from './table';

/** The font size most characters are set in. */
function bodySize(pages: Page[]): number {
  const chars = new Map<number, number>();
  for (const s of pages.flatMap((p) => p.rows).flatMap((r) => r.segments)) {
    const size = Math.round(s.size * 2) / 2;
    chars.set(size, (chars.get(size) ?? 0) + s.text.length);
  }
  return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}

function isHeading(row: Row, body: number): boolean {
  const text = rowText(row);
  if (row.segments.length !== 1 || text.length > 100 || !/\p{L}/u.test(text)) return false;
  return row.size >= 1.15 * body || (row.segments[0]!.bold && !/[.,;:]$/.test(text));
}

const toLine = (row: Row): Line => ({ page: row.page, text: rowText(row), bbox: rowBox(row) });

/** A table needs two rows with cells in the same place; a lone wide space does not make one. */
function isAligned(rows: Row[]): boolean {
  const multi = rows.filter((r) => r.segments.length > 1);
  const places = (r: Row) => r.segments.slice(1).map((s) => [s.x, s.x1, (s.x + s.x1) / 2]);
  return multi.some((a, i) =>
    multi.slice(i + 1).some((b) => places(a).some((p) => places(b).some((q) => p.some((v, k) => Math.abs(v - q[k]!) < 4)))),
  );
}

/** A single-cell row just above a table and over its value columns is a group title, not prose. */
function startsWithGroupTitle(rows: Row[], i: number): boolean {
  const [row, next] = [rows[i]!, rows[i + 1]];
  if (!next || row.segments.length !== 1 || next.segments.length < 2) return false;
  const s = row.segments[0]!;
  return next.y - row.y <= 1.8 * row.size && s.x > next.segments[0]!.x1 && s.x1 <= next.segments.at(-1)!.x1 + 20;
}

const CAPTION = /^(?:table|exhibit|schedule)\b|^[[(].*[\])]$/i;
/** "All amounts in thousands", "Figures are in USD": a line that changes what every figure means. */
const UNITS = /^\(?\s*(?:all )?(?:amounts?|figures|values|numbers|dollars|data)\b.*\b(?:in|are)\b|\b(?:in|of) (?:thousands|millions|billions)\b/i;
const isCaption = (text: string) => CAPTION.test(text) || UNITS.test(text);

/**
 * Removes the title lines just above a table from the text so far: "Table 3. ...", its units in
 * brackets and short headings. They are repeated on every chunk of the table instead.
 */
function takeCaption(blocks: Block[], first: Row): Line[] {
  const caption: Line[] = [];
  let top = first.y - first.size;
  while (caption.length < 4) {
    const block = blocks.at(-1);
    const line = block && block.kind !== 'table' ? block.lines.at(-1) : undefined;
    if (!line?.bbox || line.page !== first.page || line.text.length > 160) break;
    const gap = top - line.bbox[3];
    const title = isCaption(line.text) || (block!.kind === 'heading' && !/[.:;]$/.test(line.text));
    if (gap < -2 || gap > 3.5 * first.size || !title) break;
    caption.unshift(line);
    top = line.bbox[1];
    block!.lines.pop();
    if (!block!.lines.length) blocks.pop();
  }
  return caption;
}

/**
 * Takes back the lines just above a table that are really its column titles: single words stacked
 * over one column often do not look tabular on their own.
 */
function takeTitleRows(paragraph: Row[], table: Row[], page: Page): Row[] {
  const x = Math.min(...table.map((r) => r.segments[0]!.x));
  const x1 = Math.max(...table.map((r) => r.segments.at(-1)!.x1));
  const taken: Row[] = [];
  let first = table[0]!;
  while (paragraph.length && taken.length < 12) {
    const row = paragraph.at(-1)!;
    const near = first.y - row.y <= 2.5 * Math.max(row.size, first.size) && row.y < first.y;
    // Either inside the drawn grid, or short text standing over the value columns, away from the margin.
    const boxed = page.walls.some((w) => w.y <= row.y - 0.3 * row.size && w.y1 >= row.y - 0.3 * row.size);
    const over = row.segments.every((s) => s.x > x + 0.15 * (x1 - x) && s.x1 <= x1 + 5 && s.x1 - s.x < 0.6 * (x1 - x));
    if (!near || !(boxed || (over && !isCaption(rowText(row))))) break;
    taken.unshift(paragraph.pop()!);
    first = row;
  }
  return taken;
}

export function buildBlocks(pages: Page[]): Block[] {
  const body = bodySize(pages);
  const blocks: Block[] = [];
  /** The table that closed the last page, if it reached low enough to continue. */
  let open: { table: Table; page: number } | undefined;

  for (const page of pages) {
    const lists = splitColumns(page.rows, 0, page.width);
    let carried = open?.page === page.number - 1 ? open.table : undefined;
    open = undefined;
    for (const [l, rows] of lists.entries()) {
      let paragraph: Row[] = [];
      const flush = () => {
        if (paragraph.length) blocks.push({ kind: 'text', lines: paragraph.map(toLine) });
        paragraph = [];
      };
      for (let i = 0; i < rows.length; ) {
        const row = rows[i]!;
        const continues = carried && l === 0 && i === 0 && row.segments.length > 1 && row.y < 0.25 * page.height;
        const starts = row.segments.length > 1 || startsWithGroupTitle(rows, i);
        const end = starts ? tableEnd(rows, i) : i + 1;
        const tabular = starts && (continues || isAligned(rows.slice(i, end)));
        if (tabular) {
          const above = takeTitleRows(paragraph, rows.slice(i, end), page);
          flush();
          const table = buildTable([...above, ...rows.slice(i, end)], page, takeCaption(blocks, above[0] ?? rows[i]!), continues ? carried : undefined);
          blocks.push(table.block);
          const last = l === lists.length - 1 && end === rows.length;
          if (last && rows[end - 1]!.y > 0.7 * page.height) open = { table, page: page.number };
          i = end;
        } else if (isHeading(row, body)) {
          flush();
          blocks.push({ kind: 'heading', lines: [toLine(row)] });
          i++;
        } else {
          const above = paragraph.at(-1);
          if (above && (row.y - above.y > 1.7 * row.size || Math.abs(row.size - above.size) > 1)) flush();
          paragraph.push(row);
          i++;
        }
        carried = undefined;
      }
      flush();
    }
  }
  return blocks;
}

/** Rejoins words split with a hyphen at a line end, keeping the hyphen if the document uses it inline. */
export function joinHyphenated(blocks: Block[]): Block[] {
  const all = blocks.flatMap((b) => b.lines.map((l) => l.text)).join('\n').toLowerCase();
  for (const block of blocks) {
    if (block.kind !== 'text') continue;
    for (let i = 1; i < block.lines.length; i++) {
      const above = block.lines[i - 1]!;
      const line = block.lines[i]!;
      const stem = /(\p{L}*\p{Ll})-$/u.exec(above.text)?.[1];
      const [, rest, tail] = /^(\p{Ll}+\S*)\s*(.*)$/u.exec(line.text) ?? [];
      if (!stem || rest === undefined) continue;
      const compound = `${stem}-${/^\p{L}+/u.exec(rest)![0]}`.toLowerCase();
      above.text = (all.includes(compound) ? above.text : above.text.slice(0, -1)) + rest;
      line.text = tail!;
    }
    block.lines = block.lines.filter((l) => l.text);
  }
  return blocks;
}
