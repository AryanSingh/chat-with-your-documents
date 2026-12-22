import { describe, expect, it } from 'vitest';
import { locateQuote, unsupportedNumbers, verifyClaim, type Source } from '../../src/answer/verify.js';

const content = [
  'The monthly rent is 1,200.00 EUR, payable on the first day.',
  'Either party may end this lease with 60 days’ written notice.',
  'Plan: Pro | Monthly: 49 | Yearly: 490',
].join('\n');

function source(text = content, over: Partial<Source> = {}): Source {
  let offset = 0;
  const lines = text.split('\n').map((line, i) => {
    const span = { start: offset, end: offset + line.length, page: 1, bbox: [0, i * 10, 100, i * 10 + 10] as [number, number, number, number] };
    offset += line.length + 1;
    return span;
  });
  return { alias: 'S1', documentName: 'lease.pdf', heading: null, content: text, lines, ...over };
}
const sources = (s = source()) => new Map([[s.alias, s]]);
const claim = (text: string, quote: string, src = 'S1') => ({ text, evidence: [{ source: src, quote }] });

describe('locateQuote', () => {
  it('finds a verbatim quote and returns its offsets', () => {
    const hit = locateQuote(content, 'monthly rent is 1,200.00 EUR');
    expect(hit && content.slice(hit.start, hit.end)).toBe('monthly rent is 1,200.00 EUR');
  });

  it.each([
    ['case', 'THE MONTHLY RENT'],
    ['straight apostrophe for a curly one', "60 days' written notice"],
    ['line breaks and extra spaces', 'payable on\n  the first   day'],
    ['a quote running across lines', 'first day. Either party may end'],
    ['wrapping quotation marks', '"Either party may end this lease"'],
    ['cell separators written differently', 'Plan: Pro, Monthly: 49'.replace(',', ' |')],
  ])('tolerates %s', (_name, quote) => {
    expect(locateQuote(content, quote)).not.toBeNull();
  });

  it('maps offsets correctly when normalising changes the length', () => {
    const text = 'Of\uFB01ce\u200B   space: 40 m² available now';
    const hit = locateQuote(text, 'space: 40 m2 available');
    expect(hit && text.slice(hit.start, hit.end)).toBe('space: 40 m² available');
  });

  it.each([
    ['text that is not there', 'pets are allowed in the flat'],
    ['a paraphrase', 'the rent each month is 1,200.00'],
    ['stitching with an ellipsis', 'The monthly rent ... 60 days'],
    ['a fragment too short to mean anything', 'may'],
    ['an empty quote', '  '],
  ])('rejects %s', (_name, quote) => {
    expect(locateQuote(content, quote)).toBeNull();
  });

  it('does not match inside a longer number or word', () => {
    expect(locateQuote('Total fee: 11,200 EUR per year', '1,200 EUR per year')).toBeNull();
    expect(locateQuote('Total fee: 1,200 EUR per year', '200 EUR per year')).toBeNull();
    expect(locateQuote('This is unlawful conduct here', 'lawful conduct')).toBeNull();
  });

  it('accepts a short quote only when it is a whole cell or line', () => {
    expect(locateQuote('Plan: Pro | Monthly: 49', '49')).not.toBeNull();
    expect(locateQuote('Plan: Pro | Monthly: 49 to 60', '49')).toBeNull();
    expect(locateQuote('Status\nPaid\nDue', 'Paid')).not.toBeNull();
  });
});

describe('unsupportedNumbers', () => {
  it.each([
    ['Rent is 1200', '1,200.00 EUR'],
    ['Rent is 1,200', '1.200,00 EUR'],
    ['Rent is 1,200', '1 200 EUR'],
    ['Worth 1,00,000', 'Rs 100000'],
    ['Up 4.5%', 'up 4.50 %'],
    ['Due 12 March 2026', '2026-03-12'],
    ['Region R-57 in Q3', 'Region: R-57 | Q3: 4'],
  ])('accepts "%s" from "%s"', (text, evidence) => {
    expect(unsupportedNumbers(text, [evidence])).toEqual([]);
  });

  it.each([
    ['Notice is 90 days', '60 days', ['90']],
    ['Rent is 1,250', '1,200', ['1,250']],
    ['Total is 98', '49 | 49', ['98']],
    ['Up 45%', 'up 4.5%', ['45']],
  ])('rejects "%s" from "%s"', (text, evidence, missing) => {
    expect(unsupportedNumbers(text, [evidence])).toEqual(missing);
  });
});

describe('verifyClaim', () => {
  it('keeps a claim whose quote and numbers check out, with highlights', () => {
    const result = verifyClaim(claim('Rent is EUR 1,200.', 'monthly rent is 1,200.00 EUR'), sources(), '');
    expect(result).toMatchObject({ text: 'Rent is EUR 1,200.', evidence: [{ alias: 'S1', quote: 'monthly rent is 1,200.00 EUR' }] });
    expect(result?.evidence[0]?.highlights).toEqual([{ page: 1, bbox: [0, 0, 100, 10] }]);
  });

  it('shows the document’s own words, not the model’s copy of them', () => {
    const result = verifyClaim(claim('60 days', "EITHER PARTY may end this lease with 60 days' written"), sources(), '');
    expect(result?.evidence[0]?.quote).toBe('Either party may end this lease with 60 days’ written');
  });

  it('gives the support check the whole passage, so a line break cannot hide a "no" or an "unless"', () => {
    const s = source('The Supplier shall under no circumstances\nbe liable for any loss of customer data.');
    const result = verifyClaim(claim('The Supplier is liable', 'be liable for any loss of customer data'), sources(s), '');
    expect(result?.evidence[0]?.context).toContain('under no circumstances');
  });

  it('includes the passages before and after, for a sentence cut in two when the text was stored', () => {
    const s = source('the deposit will be forfeited', { before: 'Unless notice was given,', after: 'except in case of illness.' });
    const result = verifyClaim(claim('The deposit is lost', 'the deposit will be forfeited'), sources(s), '');
    expect(result?.evidence[0]?.context).toBe('Unless notice was given,\nthe deposit will be forfeited\nexcept in case of illness.');
  });

  it('withholds the claim when any one of its quotes is invented', () => {
    const c = { text: 'Rent is 1,200', evidence: [{ source: 'S1', quote: 'monthly rent is 1,200.00' }, { source: 'S1', quote: 'made up evidence' }] };
    expect(verifyClaim(c, sources(), '')).toBeNull();
  });

  it.each([
    ['an unknown source', claim('Rent is 1,200', 'monthly rent is 1,200.00', 'S99')],
    ['no evidence', { text: 'Rent is 1,200', evidence: [] }],
    ['a number missing from the quote', claim('Notice is 90 days', '60 days’ written notice')],
    ['an empty statement', claim('  ', 'monthly rent is 1,200.00')],
  ])('withholds a claim with %s', (_name, c) => {
    expect(verifyClaim(c, sources(), '')).toBeNull();
  });

  it('lets a claim name its document or section, and repeat a number from the question beside one from the quote', () => {
    const s = source(content, { documentName: 'lease-2026.pdf', heading: 'Section 7' });
    const c = claim('Under section 7 of lease-2026, rent is 1,200, not 1,500.', 'monthly rent is 1,200.00');
    expect(verifyClaim(c, sources(s), 'Is rent 1500?')).not.toBeNull();
  });

  it('does not take a number from the file name as evidence', () => {
    const s = source('Invoices are due within thirty days.', { documentName: 'terms_90.pdf' });
    expect(verifyClaim(claim('Invoices are due within 90 days.', 'Invoices are due within thirty days'), sources(s), '')).toBeNull();
  });

  it('does not let the question put its own number into the answer', () => {
    const s = source('The late fee is 250 dollars.');
    expect(verifyClaim(claim('The late fee is 500 dollars.', 'late fee is 250 dollars'), sources(s), 'Is the late fee 500 dollars?')).toBeNull();
  });
});

describe('quotes from table rows', () => {
  const table = 'Year: 2008 | Bills: 1.48 | Bonds: 4.28 | 10-year: 3.66\nYear: 2009 | Bills: .16 | Bonds: 4.08 | 10-year: 3.26';
  const check = (text: string, quote: string) => verifyClaim(claim(text, quote), sources(source(table)), '');

  it('accepts exact cells of one row with the cells between them left out', () => {
    const result = check('The 10-year yield in 2009 was 3.26.', 'Year: 2009 | 10-year: 3.26');
    expect(result?.evidence[0]?.quote).toBe('Year: 2009 | … | 10-year: 3.26');
    expect(result?.evidence[0]?.highlights).toHaveLength(1);
  });
  it.each([
    ['cells from two rows', 'The 10-year yield in 2009 was 3.66.', 'Year: 2009 | 10-year: 3.66'],
    ['part of a cell', 'The 10-year yield in 2009 was 3.2.', 'Year: 2009 | 10-year: 3.2'],
    ['cells out of order', 'The 10-year yield in 2009 was 3.26.', '10-year: 3.26 | Year: 2009'],
    ['a number only in a cell that was left out', 'The bond yield in 2009 was 4.08.', 'Year: 2009 | 10-year: 3.26'],
  ])('refuses %s', (_, text, quote) => expect(check(text, quote)).toBeNull());
});

describe('a number that the quote left out', () => {
  const lease = 'Lease for 12 Mill Lane.\nThe monthly rent is 900 EUR.\nThe deposit is 1,800 EUR.\nClause 7 covers pets. Clause 7 also covers guests.\nItem: Parking | Fee: 45\nBoth keys cost 30 EUR.\nThe other 30 days are free.';
  const check = (text: string, quote = 'The monthly rent is 900 EUR.') => verifyClaim(claim(text, quote), sources(source(lease)), '');

  it('is proven by adding the one line that states it, as a quote the reader can see', () => {
    expect(check('The monthly rent for 12 Mill Lane is 900 EUR.')?.evidence.map((e) => e.quote)).toEqual(['The monthly rent is 900 EUR.', 'Lease for 12 Mill Lane.']);
  });
  it.each([
    ['is nowhere in the passage', 'The monthly rent for 14 Mill Lane is 900 EUR.'],
    ['is in a table row', 'The monthly rent is 900 EUR and parking costs 45.'],
    ['is on more than one line', 'The monthly rent is 900 EUR and the keys cost 30 EUR.'],
    ['is the only number in the statement', 'The deposit is 1,800 EUR.'],
  ])('is refused when it %s', (_, text) => expect(check(text)).toBeNull());
});
