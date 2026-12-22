import type { Answer, Citation } from '@app/shared';

export type SourceRef = { number: number; label: string; aiDirected: boolean; citation: Citation };
export type Notice = { tone: 'info' | 'warn'; text: string };
export type AnswerView = {
  /** Replaces the written answer when there is none. */
  headline: string | null;
  claims: { text: string; sources: SourceRef[] }[];
  relatedTitle: string | null;
  related: SourceRef[];
  notices: Notice[];
};

const NOT_FOUND = "I couldn't find this in your documents.";

export function citationLabel(c: Citation): string {
  const where = c.page !== null ? `p. ${c.page}` : c.heading;
  return where ? `${c.documentName}, ${where}` : c.documentName;
}

const keyOf = (c: Citation) => JSON.stringify([c.documentId, c.version, c.page, c.quote]);

function numberer() {
  const numbers = new Map<string, number>();
  return (citation: Citation): SourceRef => {
    const key = keyOf(citation);
    const number = numbers.get(key) ?? numbers.size + 1;
    numbers.set(key, number);
    return { number, label: citationLabel(citation), aiDirected: citation.aiDirected, citation };
  };
}

function headlineFor(answer: Answer): string | null {
  switch (answer.status) {
    case 'answered':
      return answer.claims.length ? null : NOT_FOUND;
    case 'not_found':
      return NOT_FOUND;
    case 'quotes_only':
      return 'No AI model is configured, so here are the closest passages instead of a written answer.';
    case 'source_deleted':
      return 'A document this answer used was deleted, so the answer has been erased.';
  }
}

function noticesFor(answer: Answer): Notice[] {
  const notices: Notice[] = [];
  const withheld = answer.withheldCount;
  if (answer.outdated) {
    notices.push({ tone: 'warn', text: 'A document cited here has been replaced since this was written.' });
  }
  if (withheld > 0) {
    const what = withheld === 1 ? 'statement was left out because it' : 'statements were left out because they';
    notices.push({ tone: 'warn', text: `${withheld} ${what} couldn't be verified against your documents.` });
  }
  if (answer.excludedDocuments.length) {
    notices.push({
      tone: 'info',
      text: `Not searched because they weren't ready: ${answer.excludedDocuments.join(', ')}.`,
    });
  }
  return notices;
}

export function toAnswerView(answer: Answer): AnswerView {
  const ref = numberer();
  // An erased answer shows nothing of its source, whatever the payload carries.
  const erased = answer.status === 'source_deleted';
  const claims =
    answer.status === 'answered'
      ? answer.claims.map((c) => ({ text: c.text, sources: c.citations.map(ref) }))
      : [];
  const related = erased || claims.length ? [] : answer.related.map(ref);
  return {
    headline: headlineFor(answer),
    claims,
    relatedTitle: related.length
      ? answer.status === 'quotes_only'
        ? 'Closest passages'
        : 'Closest passages (not an answer)'
      : null,
    related,
    notices: erased ? [] : noticesFor(answer),
  };
}
