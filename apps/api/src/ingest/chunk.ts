import { isAiDirected } from './flags';
import type { Block, Chunk, Line, LineSpan } from './types';

export const TARGET_CHUNK = 1200;
/** A table row is kept whole up to this size, even though it is over the target. */
export const MAX_CHUNK = 4000;

type Piece = Line & { block: number; kind: Block['kind'] };

const graphemes = new Intl.Segmenter();

/** The nearest cut at or before `size` that does not divide a character. */
function characterCut(text: string, size: number): number {
  const start = graphemes.segment(text).containing(size)?.index ?? size;
  if (start > 0) return start;
  // One enormous cluster: still never split a surrogate pair.
  return /[\uD800-\uDBFF]/.test(text.charAt(size - 1)) ? size - 1 : size;
}

function splitAtWords(text: string, size: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const space = rest.lastIndexOf(' ', size);
    const cut = space > 0 ? space : characterCut(rest, size);
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  parts.push(rest);
  return parts;
}

/** A table's repeated title lines may not crowd out its rows. */
const MAX_CONTEXT = 1500;
// Named cells make long rows; a chunk needs room for several of them after the titles.
const MIN_ROWS = 1500;

function pieces(lines: Line[], block: number, kind: Block['kind']): Piece[] {
  return lines
    .filter((l) => l.text.trim() !== '')
    .flatMap((l) => {
      const limit = kind === 'table' ? MAX_CHUNK : TARGET_CHUNK;
      const texts = l.text.length > limit ? splitAtWords(l.text, TARGET_CHUNK) : [l.text];
      return texts.map((text) => ({ ...l, text, block, kind }));
    });
}

function contextOf(block: Block, index: number): Piece[] {
  let length = 0;
  return pieces(block.context ?? [], index, block.kind).filter((p) => (length += p.text.length + 1) <= MAX_CONTEXT);
}

export function chunkBlocks(blocks: Block[]): Chunk[] {
  const chunks: Chunk[] = [];
  let heading: string | null = null;
  let content = '';
  let spans: LineSpan[] = [];
  let kind = 'heading' as Block['kind'];
  let last: Piece | undefined;
  /** The repeated lines the open chunk already carries, and their length. */
  let carried = '';
  let carriedLength = 0;

  const flush = () => {
    if (spans.length === 0) return;
    const pages = spans.map((s) => s.page);
    chunks.push({
      ordinal: chunks.length,
      pageStart: Math.min(...pages),
      pageEnd: Math.max(...pages),
      heading,
      kind: kind === 'table' ? 'table' : 'text',
      content,
      lines: spans,
      aiDirected: isAiDirected(content),
    });
    content = '';
    spans = [];
    kind = 'heading';
    carried = '';
    carriedLength = 0;
  };
  /** Title lines alone are not a chunk's body, so they leave `kind` alone. */
  const add = (piece: Piece, isBody = true) => {
    if (spans.length > 0) content += piece.block === last?.block || last?.kind === 'heading' ? '\n' : '\n\n';
    spans.push({ start: content.length, end: content.length + piece.text.length, page: piece.page, bbox: piece.bbox });
    content += piece.text;
    if (isBody && piece.kind !== 'heading') kind = piece.kind;
    last = piece;
  };

  for (const [index, block] of blocks.entries()) {
    const context = contextOf(block, index);
    const key = context.map((p) => p.text).join('\n');
    for (const piece of pieces(block.lines, index, block.kind)) {
      const size = content.length + piece.text.length + 2;
      // A heading stays with what follows it, so a chunk holding only headings is not closed early.
      const hasBody = kind !== 'heading';
      const newSection = piece.kind === 'heading' || (piece.kind !== kind && hasBody) || (key !== '' && key !== carried && hasBody);
      const target = Math.max(TARGET_CHUNK, carriedLength + MIN_ROWS);
      if ((hasBody && (newSection || size > target)) || size > MAX_CHUNK) flush();
      if (piece.kind === 'heading') heading = piece.text.replace(/^#+\s*/, '').trim();
      if (block.title) heading = block.title;
      if (key !== '' && key !== carried) {
        for (const line of context) add(line, false);
        carried = key;
        carriedLength = key.length;
      }
      add(piece);
    }
  }
  flush();
  flagSplitInjections(chunks);
  return chunks;
}

/** An instruction cut by a chunk boundary is flagged on both sides. */
function flagSplitInjections(chunks: Chunk[]): void {
  for (let i = 1; i < chunks.length; i++) {
    const a = chunks[i - 1]!;
    const b = chunks[i]!;
    if (a.aiDirected || b.aiDirected) continue;
    if (isAiDirected(`${a.content.slice(-300)}\n${b.content.slice(0, 300)}`)) a.aiDirected = b.aiDirected = true;
  }
}
