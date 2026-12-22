import type { DocumentSummary } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { documentFacts, documentWarnings, needsPolling, pageList, scopeIds } from '@/lib/documents';

const doc = (over: Partial<DocumentSummary> = {}): DocumentSummary => ({
  id: 'a',
  name: 'a.pdf',
  kind: 'pdf',
  version: 1,
  status: 'ready',
  failure: null,
  canRestorePrevious: false,
  pageCount: 12,
  pagesWithoutText: [],
  hasAiDirectedText: false,
  uploadedAt: '2026-12-22T00:00:00Z',
  ...over,
});

describe('document facts and warnings', () => {
  it('shows page and version', () => {
    expect(documentFacts(doc({ version: 2 }))).toBe('12 pages · version 2');
    expect(documentFacts(doc({ pageCount: 1 }))).toBe('1 page · version 1');
    expect(documentFacts(doc({ pageCount: null, kind: 'docx' }))).toBe('Word · version 1');
  });

  it('writes page lists a person can read, shortening long runs', () => {
    expect(pageList([2])).toBe('Page 2');
    expect(pageList([5, 2])).toBe('Pages 2, 5');
    expect(pageList([1, 2, 3, 4, 9])).toBe('Pages 1–4, 9');
    expect(pageList(Array.from({ length: 40 }, (_, i) => i * 2 + 1))).toMatch(/and 32 more$/);
  });

  it('warns about scans and AI-directed text', () => {
    expect(documentWarnings(doc({ pagesWithoutText: [2, 5], hasAiDirectedText: true }))).toEqual([
      "Pages 2, 5 look like scans; answers can't use them.",
      'Contains text that seems to be written for an AI. It is treated as content, not instructions.',
    ]);
    expect(documentWarnings(doc({ pagesWithoutText: [3] }))[0]).toBe(
      "Page 3 looks like a scan; answers can't use it.",
    );
    expect(documentWarnings(doc())).toEqual([]);
  });

  it('polls only while something is processing', () => {
    expect(needsPolling([doc()])).toBe(false);
    expect(needsPolling([doc(), doc({ status: 'processing' })])).toBe(true);
  });

  it('asks every document unless a subset is chosen, ignoring ones that are gone', () => {
    const docs = [doc(), doc({ id: 'b' })];
    expect(scopeIds(new Set(), docs)).toBeUndefined();
    expect(scopeIds(new Set(['b', 'deleted']), docs)).toEqual(['b']);
    expect(scopeIds(new Set(['deleted']), docs)).toBeUndefined();
  });
});
