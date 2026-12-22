import { isAiDirected } from './flags';
import type { Block, Chunk, Line, LineSpan } from './types';

export const TARGET_CHUNK = 1200;
/** A table row is kept whole up to this size, even though it is over the target. */
export const MAX_CHUNK = 4000;

type Piece = Line & { block: number; kind: Block['kind'] };

function splitAtWords(text: string, size: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const space = rest.lastIndexOf(' ', size);
    const cut = space > 0 ? space : size;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  parts.push(rest);
  return parts;
}

function pieces(blocks: Block[]): Piece[] {
  return blocks.flatMap((b, block) =>
    b.lines
      .filter((l) => l.text.trim() !== '')
      .flatMap((l) => {
        const limit = b.kind === 'table' ? MAX_CHUNK : TARGET_CHUNK;
        const texts = l.text.length > limit ? splitAtWords(l.text, TARGET_CHUNK) : [l.text];
        return texts.map((text) => ({ ...l, text, block, kind: b.kind }));
      }),
  );
}

export function chunkBlocks(blocks: Block[]): Chunk[] {
  const chunks: Chunk[] = [];
  let heading: string | null = null;
  let content = '';
  let spans: LineSpan[] = [];
  let kind: Block['kind'] = 'heading';
  let last: Piece | undefined;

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
  };

  for (const piece of pieces(blocks)) {
    const size = content.length + piece.text.length + 2;
    // A heading stays with what follows it, so a chunk holding only headings is not closed early.
    const hasBody = kind !== 'heading';
    const newSection = piece.kind === 'heading' || (piece.kind !== kind && hasBody);
    if ((hasBody && (newSection || size > TARGET_CHUNK)) || size > MAX_CHUNK) flush();
    if (piece.kind === 'heading') heading = piece.text.replace(/^#+\s*/, '').trim();

    if (spans.length > 0) content += piece.block === last?.block || last?.kind === 'heading' ? '\n' : '\n\n';
    spans.push({ start: content.length, end: content.length + piece.text.length, page: piece.page, bbox: piece.bbox });
    content += piece.text;
    if (piece.kind !== 'heading') kind = piece.kind;
    last = piece;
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
