import type { DocumentKind } from '@app/shared';
import { chunkBlocks } from './chunk';
import { extractDocx } from './docx';
import { extractPdf } from './pdf/extract';
import { extractText } from './text';
import { UnreadableFile, type ExtractedDoc, type IngestResult } from './types';

export async function extract(bytes: Uint8Array, kind: DocumentKind): Promise<ExtractedDoc> {
  if (kind === 'pdf') return extractPdf(bytes);
  if (kind === 'docx') return extractDocx(bytes);
  return extractText(bytes);
}

export async function parse(bytes: Uint8Array, kind: DocumentKind): Promise<IngestResult> {
  const { pageCount, pagesWithoutText, blocks } = await extract(bytes, kind);
  const chunks = chunkBlocks(blocks);
  if (!chunks.length) throw new UnreadableFile('This file is empty: we found no text in it.');
  return { pageCount, pagesWithoutText, chunks };
}
