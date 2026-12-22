import type { DocumentKind } from '@app/shared';
import { decodeText } from './sanitize';
import { UnreadableFile, type DetectKind } from './types';
import { zipEntries } from './zip';

const EXPECTED: Record<string, DocumentKind> = { pdf: 'pdf', docx: 'docx', txt: 'text', md: 'text', markdown: 'text' };
const UNSUPPORTED = 'Only PDF, DOCX, TXT and MD files are supported.';

const hasPdfHeader = (bytes: Uint8Array, window: number) =>
  Buffer.from(bytes.subarray(0, window)).includes('%PDF-', 0, 'latin1');

export const detectKind: DetectKind = (bytes, filename) => {
  if (bytes.length === 0) throw new UnreadableFile('This file is empty.');
  const ext = /\.([^./\\]+)$/.exec(filename)?.[1]?.toLowerCase() ?? '';
  const expected = EXPECTED[ext];
  if (!expected) throw new UnreadableFile(UNSUPPORTED);

  // Some producers put junk before the PDF header; only trust that for files named .pdf.
  const isPdf = hasPdfHeader(bytes, expected === 'pdf' ? 1024 : 5);
  if (expected === 'pdf') {
    if (isPdf) return 'pdf';
    throw new UnreadableFile('This file is named .pdf but is not a PDF inside.');
  }
  if (isPdf) throw new UnreadableFile(`This is a PDF file named .${ext}. Rename it to .pdf and upload it again.`);
  if (expected === 'docx') {
    if (zipEntries(bytes).some((e) => e.name === 'word/document.xml')) return 'docx';
    throw new UnreadableFile('This file is named .docx but is not a Word document inside.');
  }
  if (decodeText(bytes) === null) {
    throw new UnreadableFile('This file is not readable text. Save it as UTF-8 and upload it again.');
  }
  return 'text';
};
