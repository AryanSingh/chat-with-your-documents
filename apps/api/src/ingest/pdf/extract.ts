import { UnreadableFile, type Block, type ExtractedDoc } from '../types';
import { buildBlocks, joinHyphenated } from './blocks';
import { dropRunningRows, type Page } from './furniture';
import { readPdf } from './read';
import { buildRows } from './rows';

export async function extractPdf(bytes: Uint8Array): Promise<ExtractedDoc> {
  const read = await readPdf(bytes);
  const pagesWithoutText = read.filter((p) => !p.items.length).map((p) => p.number);
  if (pagesWithoutText.length === read.length) {
    throw new UnreadableFile('This PDF has no text. It looks like a scan, and scanned pages are not supported.');
  }
  const pages: Page[] = read.map((p) => ({ number: p.number, width: p.width, height: p.height, rows: buildRows(p.items, p.number), rules: p.rules, walls: p.walls }));
  dropRunningRows(pages);

  // Text written in another direction (margin stamps, axis labels) is kept, after the page's body.
  const stamps: Block[] = read.flatMap((p) =>
    p.sideways.length
      ? [{ kind: 'text' as const, lines: p.sideways.map((i) => ({ page: p.number, text: i.text, bbox: i.box })) }]
      : [],
  );
  const blocks: Block[] = [];
  const body = joinHyphenated(buildBlocks(pages));
  for (const page of read) {
    blocks.push(...body.filter((b) => b.lines[0]?.page === page.number));
    blocks.push(...stamps.filter((b) => b.lines[0]!.page === page.number));
  }
  return { pageCount: read.length, pagesWithoutText, blocks };
}
