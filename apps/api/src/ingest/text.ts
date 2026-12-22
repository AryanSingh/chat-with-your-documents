import { decodeText, sanitize } from './sanitize';
import { markdownCells, tableRow } from './tables';
import { UnreadableFile, type Block, type ExtractedDoc, type Line } from './types';

const HEADING = /^\s{0,3}#{1,6}\s+\S/;
const FENCE = /^\s*(```|~~~)/;
const SEPARATOR = /^(?=.*\|)\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

const line = (text: string): Line => ({ page: 1, text, bbox: null });

/** Paragraphs, Markdown headings and Markdown tables. Wording is left exactly as written. */
export function extractText(bytes: Uint8Array): ExtractedDoc {
  const decoded = decodeText(bytes);
  if (decoded === null) throw new UnreadableFile('We could not read this file as text.');
  const source = sanitize(decoded).split('\n').map((l) => l.trimEnd());
  const blocks: Block[] = [];
  let paragraph: Line[] = [];
  let fenced = false;
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'text', lines: paragraph });
    paragraph = [];
  };

  for (let i = 0; i < source.length; i++) {
    const text = source[i]!;
    if (FENCE.test(text)) fenced = !fenced;
    if (!text.trim()) flush();
    else if (!fenced && HEADING.test(text)) {
      flush();
      blocks.push({ kind: 'heading', lines: [line(text)] });
    } else if (!fenced && text.includes('|') && SEPARATOR.test(source[i + 1] ?? '')) {
      flush();
      const header = markdownCells(text);
      const lines = [line(text)];
      for (i += 2; source[i]?.includes('|'); i++) lines.push(line(tableRow(markdownCells(source[i]!), header)));
      i--;
      blocks.push({ kind: 'table', header, lines });
    } else paragraph.push(line(text));
  }
  flush();
  return { pageCount: null, pagesWithoutText: [], blocks };
}
