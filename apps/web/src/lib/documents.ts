import type { DocumentSummary } from '@app/shared';

const KIND = { pdf: 'PDF', docx: 'Word', text: 'Text' } as const;
const MAX_RANGES = 8;

export function documentFacts(doc: DocumentSummary): string {
  const size =
    doc.pageCount === null ? KIND[doc.kind] : `${doc.pageCount} ${doc.pageCount === 1 ? 'page' : 'pages'}`;
  return `${size} · version ${doc.version}`;
}

/** [1,2,3,9] -> "Pages 1–3, 9". A 1,000-page scan must not print 1,000 numbers. */
export function pageList(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  for (const page of sorted) {
    const last = ranges.at(-1);
    if (last && page === last[1] + 1) last[1] = page;
    else ranges.push([page, page]);
  }
  const shown = ranges.slice(0, MAX_RANGES).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`));
  const hidden = ranges.slice(MAX_RANGES).reduce((sum, [a, b]) => sum + b - a + 1, 0);
  const more = hidden ? ` and ${hidden} more` : '';
  return `${sorted.length === 1 ? 'Page' : 'Pages'} ${shown.join(', ')}${more}`;
}

export function documentWarnings(doc: DocumentSummary): string[] {
  const warnings: string[] = [];
  const unread = doc.pagesWithoutText;
  if (unread.length) {
    const tail = unread.length === 1 ? "looks like a scan; answers can't use it." : "look like scans; answers can't use them.";
    warnings.push(`${pageList(unread)} ${tail}`);
  }
  if (doc.hasAiDirectedText) {
    warnings.push(
      'Contains text that seems to be written for an AI. It is treated as content, not instructions.',
    );
  }
  return warnings;
}

export const needsPolling = (docs: DocumentSummary[]) => docs.some((d) => d.status === 'processing');

/** undefined means "every document", which is also what the API assumes. */
export function scopeIds(chosen: ReadonlySet<string>, docs: DocumentSummary[]): string[] | undefined {
  const ids = docs.filter((d) => chosen.has(d.id)).map((d) => d.id);
  return ids.length ? ids : undefined;
}
