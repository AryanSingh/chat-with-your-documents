import type { Answer, Citation } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { toAnswerView } from '@/lib/answer-view';

const cite = (over: Partial<Citation> = {}): Citation => ({
  documentId: 'd1',
  documentName: 'lease.pdf',
  version: 1,
  page: 3,
  heading: null,
  quote: 'monthly rent is 1,200 EUR',
  highlights: [],
  aiDirected: false,
  ...over,
});

const answer = (over: Partial<Answer> = {}): Answer => ({
  status: 'answered',
  claims: [{ text: 'The rent is 1,200 EUR.', citations: [cite()] }],
  related: [],
  withheldCount: 0,
  excludedDocuments: [],
  outdated: false,
  ...over,
});

describe('toAnswerView', () => {
  it('numbers sources per answer and reuses the number for the same passage', () => {
    const view = toAnswerView(
      answer({
        claims: [
          { text: 'a', citations: [cite()] },
          { text: 'b', citations: [cite({ quote: 'other', page: 4 }), cite()] },
        ],
      }),
    );
    expect(view.claims.map((c) => c.sources.map((s) => s.number))).toEqual([[1], [2, 1]]);
    expect(view.claims[0]?.sources[0]?.label).toBe('lease.pdf, p. 3');
  });

  it('labels sources without pages by heading, or just the document', () => {
    const view = toAnswerView(
      answer({
        claims: [
          {
            text: 'a',
            citations: [
              cite({ page: null, heading: 'Fees', documentName: 'terms.docx' }),
              cite({ page: null, quote: 'x', documentName: 'notes.txt' }),
            ],
          },
        ],
      }),
    );
    expect(view.claims[0]?.sources.map((s) => s.label)).toEqual(['terms.docx, Fees', 'notes.txt']);
  });

  it('says not found, and that the closest passages are not an answer', () => {
    const view = toAnswerView(answer({ status: 'not_found', claims: [], related: [cite()] }));
    expect(view.headline).toBe("I couldn't find this in your documents.");
    expect(view.relatedTitle).toBe('Closest passages (not an answer)');
    expect(view.related).toHaveLength(1);
    expect(view.claims).toEqual([]);
  });

  it('explains quotes-only mode', () => {
    const view = toAnswerView(answer({ status: 'quotes_only', claims: [], related: [cite()] }));
    expect(view.headline).toBe(
      'No AI model is configured, so here are the closest passages instead of a written answer.',
    );
    expect(view.relatedTitle).toBe('Closest passages');
  });

  it('shows nothing of an erased answer', () => {
    const view = toAnswerView(answer({ status: 'source_deleted', claims: [], related: [] }));
    expect(view.headline).toBe(
      'A document this answer used was deleted, so the answer has been erased.',
    );
    expect(view.claims).toEqual([]);
    expect(view.related).toEqual([]);
  });

  it('never presents an "answered" with no claims as an answer', () => {
    expect(toAnswerView(answer({ claims: [] })).headline).toBe(
      "I couldn't find this in your documents.",
    );
  });

  it('counts withheld statements in plain words', () => {
    expect(toAnswerView(answer({ withheldCount: 2 })).notices).toContainEqual({
      tone: 'warn',
      text: "2 statements were left out because they couldn't be verified against your documents.",
    });
    expect(toAnswerView(answer({ withheldCount: 1 })).notices[0]?.text).toBe(
      "1 statement was left out because it couldn't be verified against your documents.",
    );
  });

  it('flags outdated answers, skipped documents and AI-directed sources', () => {
    const view = toAnswerView(
      answer({
        outdated: true,
        excludedDocuments: ['a.pdf', 'b.pdf'],
        claims: [{ text: 'x', citations: [cite({ aiDirected: true })] }],
      }),
    );
    expect(view.notices.map((n) => n.text)).toEqual([
      'A document cited here has been replaced since this was written.',
      "Not searched because they weren't ready: a.pdf, b.pdf.",
    ]);
    expect(view.claims[0]?.sources[0]?.aiDirected).toBe(true);
  });
});
