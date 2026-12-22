import mammoth from 'mammoth';
import { parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import { isValue } from './pdf/geometry';
import { sanitize } from './sanitize';
import { tableRow } from './tables';
import { UnreadableFile, type Block, type ExtractedDoc, type Line } from './types';
import { fitsWhenInflated } from './zip';

const MB = 1024 * 1024;

const isElement = (n: Tree.ChildNode): n is Tree.Element => 'tagName' in n;
const children = (n: Tree.Element) => n.childNodes.filter(isElement);

function textOf(node: Tree.ChildNode): string {
  if ('value' in node) return node.value;
  if (!isElement(node)) return '';
  if (node.tagName === 'br') return ' ';
  const inner = node.childNodes.map(textOf).join('');
  return ['p', 'li', 'td', 'th', 'tr'].includes(node.tagName) ? `${inner} ` : inner;
}

const clean = (node: Tree.ChildNode) => sanitize(textOf(node)).replace(/\s+/g, ' ').trim();
const line = (text: string): Line => ({ page: 1, text, bbox: null });

const descendants = (n: Tree.Element, tag: string): Tree.Element[] =>
  children(n).flatMap((c) => (c.tagName === tag ? [c] : c.tagName === 'table' ? [] : descendants(c, tag)));

const isBold = (cell: Tree.Element): boolean => {
  const text = clean(cell);
  return !text || descendants(cell, 'strong').map(clean).join(' ') === text;
};

type Cell = { text: string; column: number; span: number };

/** Lays cells out on a grid. A vertically merged cell repeats its value on every row it covers. */
function grid(rows: Tree.Element[]): Cell[][] {
  const out: Cell[][] = rows.map(() => []);
  const taken = rows.map(() => new Set<number>());
  for (const [r, row] of rows.entries()) {
    let column = 0;
    for (const cell of children(row)) {
      while (taken[r]!.has(column)) column++;
      const attr = (name: string) => Number(cell.attrs.find((a) => a.name === name)?.value ?? 1);
      const span = attr('colspan');
      for (let y = r; y < Math.min(rows.length, r + attr('rowspan')); y++) {
        out[y]!.push({ text: clean(cell), column, span });
        for (let x = column; x < column + span; x++) taken[y]!.add(x);
      }
      column += span;
    }
    out[r]!.sort((a, b) => a.column - b.column);
  }
  return out;
}

/** Marked header rows, or a first row that is visibly unlike the rows under it. */
function headerCount(rows: Tree.Element[], cells: Cell[][]): number {
  const marked = rows.findIndex((r) => !children(r).some((c) => c.tagName === 'th'));
  if (marked > 0) return marked;
  if (rows.length < 2) return 0;
  const hasValues = (row: Cell[]) => row.some((c) => c.column > 0 && isValue(c.text));
  if (hasValues(cells[0]!)) return 0;
  const bold = children(rows[0]!).every(isBold) && !children(rows[1]!).every(isBold);
  return bold || cells.slice(1).some(hasValues) ? 1 : 0;
}

function tableBlock(table: Tree.Element): Block {
  const rows = descendants(table, 'tr');
  const cells = grid(rows);
  const n = headerCount(rows, cells);
  const titles: string[][] = [];
  for (const row of cells.slice(0, n)) {
    for (const c of row) {
      for (let x = c.column; x < c.column + c.span; x++) {
        const column = (titles[x] ??= []);
        if (c.text && column.at(-1) !== c.text) column.push(c.text);
      }
    }
  }
  const header = Array.from(titles, (t) => t?.join(' ') ?? '');
  const lines = cells.map((row, r) => {
    if (r < n || n === 0) return line(row.map((c) => c.text).join(' | '));
    // A merged cell is named after every column it covers, never only the first.
    const names = row.map((c) => [...new Set(header.slice(c.column, c.column + c.span))].filter(Boolean).join(' / '));
    return line(tableRow(row.map((c) => c.text), names));
  });
  return { kind: 'table', lines: lines.filter((l) => l.text.trim()), ...(n ? { header } : {}) };
}

const isList = (n: Tree.ChildNode) => isElement(n) && (n.tagName === 'ul' || n.tagName === 'ol');

function blocksOf(node: Tree.Element): Block[] {
  if (node.tagName === 'table') return [tableBlock(node)];
  if (node.tagName === 'ul' || node.tagName === 'ol') return children(node).flatMap(blocksOf);
  // Contracts nest sub-clauses inside the item that names the clause.
  const nested = node.childNodes.filter((n): n is Tree.Element => isList(n));
  if (nested.length > 0) {
    const own = sanitize(node.childNodes.filter((n) => !isList(n)).map(textOf).join('')).replace(/\s+/g, ' ').trim();
    return [...(own ? [{ kind: 'text' as const, lines: [line(own)] }] : []), ...nested.flatMap(blocksOf)];
  }
  const text = clean(node);
  if (!text) return [];
  return [{ kind: /^h[1-6]$/.test(node.tagName) ? 'heading' : 'text', lines: [line(text)] }];
}

export const htmlBlocks = (html: string): Block[] => parseFragment(html).childNodes.filter(isElement).flatMap(blocksOf);

export async function extractDocx(bytes: Uint8Array): Promise<ExtractedDoc> {
  if (!fitsWhenInflated(bytes, 200 * MB, 50 * MB)) {
    throw new UnreadableFile('This Word document is damaged or too large to read once unpacked.');
  }
  let html: string;
  try {
    const noImages = mammoth.images.imgElement(async () => ({ src: '' }));
    html = (await mammoth.convertToHtml({ buffer: Buffer.from(bytes) }, { convertImage: noImages })).value;
  } catch {
    throw new UnreadableFile('We could not read this Word document. The file may be damaged.');
  }
  return { pageCount: null, pagesWithoutText: [], blocks: htmlBlocks(html) };
}
