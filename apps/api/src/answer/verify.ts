/**
 * The product's central promise lives here: a statement is shown only if code, not a
 * prompt, has found its quote in the source and its numbers in the quote.
 */
import type { Highlight } from '@app/shared';
import type { LineSpan } from '../ingest/types.js';

export type Source = {
  /** The label we gave this passage in the prompt, such as "S3". */
  alias: string;
  documentName: string;
  heading: string | null;
  content: string;
  lines: LineSpan[];
  /** The neighbouring passages. A sentence or a table's unit line can sit across the cut. */
  before?: string | null;
  after?: string | null;
};
export type DraftClaim = { text: string; evidence: { source: string; quote: string }[] };
export type VerifiedEvidence = {
  alias: string;
  /** Copied from the document, not from the model. */
  quote: string;
  /** The whole passage and its neighbours, so the support check sees any "no", "unless" or unit nearby. */
  context: string;
  highlights: Highlight[];
};
export type VerifiedClaim = { text: string; evidence: VerifiedEvidence[] };

/** Where a quote was found; `cells` holds the quoted cells when parts of a row were left out. */
type Located = { start: number; end: number; cells?: string };

export function verifyClaim(
  claim: DraftClaim,
  sources: ReadonlyMap<string, Source>,
  question: string,
): VerifiedClaim | null {
  const text = claim.text.trim();
  if (!text || claim.evidence.length === 0) return null;

  const evidence: VerifiedEvidence[] = [];
  const quoted: string[] = [];
  const names: string[] = [];
  const cite = (source: Source, hit: Located) => {
    const touched = source.lines.filter((l) => l.start < hit.end && l.end > hit.start);
    const copied = hit.cells ?? source.content.slice(hit.start, hit.end);
    evidence.push({
      alias: source.alias,
      quote: copied,
      context: [source.before, source.content, source.after].filter(Boolean).join('\n'),
      highlights: touched.flatMap((l) => (l.bbox ? [{ page: l.page, bbox: l.bbox }] : [])),
    });
    quoted.push(copied, source.heading ?? '');
    names.push(source.documentName);
  };
  for (const { source: alias, quote } of claim.evidence) {
    const source = sources.get(alias);
    if (!source) return null;
    const hit: Located | null = locateQuote(source.content, quote) ?? locateCells(source.content, quote);
    // One bad quote sinks the whole claim: we cannot tell which part it was holding up.
    if (!hit) return null;

    cite(source, hit);
  }
  if (numbersHold(text, quoted, names, question)) return { text, evidence };

  const missing = linesProving(unsupportedNumbers(withoutNames(text, names), quoted), claim.evidence.flatMap((e) => sources.get(e.source) ?? []));
  // Something in the statement must rest on the model's own quote.
  if (!missing || missing.length >= numbersIn(withoutNames(text, names).normalize('NFKC')).length) return null;
  for (const { source, hit } of missing) cite(source, hit);
  return numbersHold(text, quoted, names, question) ? { text, evidence } : null;
}

/**
 * "The rent for 12 Mill Lane is 900 EUR" quotes the rent but not the address. If a number is on
 * exactly one line of the cited passages, that line becomes a quote too, for the reader and the
 * support check to see. Table rows are left out: there, a stray number is probably the wrong cell.
 */
function linesProving(numbers: string[], cited: Source[]): { source: Source; hit: Located }[] | null {
  const found = numbers.map((number) => {
    const lines = [...new Set(cited)].flatMap((source) =>
      source.lines
        .filter((l) => unsupportedNumbers(number, [source.content.slice(l.start, l.end)]).length === 0)
        .map((l) => ({ source, hit: { start: l.start, end: l.end } })));
    const [only] = lines;
    return lines.length === 1 && only && !only.source.content.slice(only.hit.start, only.hit.end).includes('|') ? only : null;
  });
  return found.every((f) => f !== null) ? found : null;
}

/** Naming the document is fine; a number that only occurs in its file name proves nothing. */
function withoutNames(text: string, names: string[]): string {
  return names.flatMap((n) => [n, n.replace(/\.\w+$/, '')]).filter(Boolean).reduce((rest, name) => rest.replaceAll(name, ' '), text);
}

function numbersHold(text: string, quoted: string[], names: string[], question: string): boolean {
  const rest = withoutNames(text, names);
  const unproven = unsupportedNumbers(rest, quoted);
  if (unproven.length === 0) return true;
  // "60 days are needed, so 40 is not enough" may repeat the asker's 40, but only next to a
  // number from the source. Otherwise the question would be supplying its own answer.
  const fromSource = numbersIn(rest.normalize('NFKC')).length > unproven.length;
  return fromSource && unsupportedNumbers(rest, [...quoted, question]).length === 0;
}

// ---- quotes

const MIN_QUOTE_CHARS = 8;

/** Finds `quote` in `content`, ignoring differences that never change meaning. */
export function locateQuote(content: string, quote: string): { start: number; end: number } | null {
  const haystack = normalise(content);
  const needle = normalise(quote).text.trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!needle) return null;

  for (let at = haystack.text.indexOf(needle); at !== -1; at = haystack.text.indexOf(needle, at + 1)) {
    const end = at + needle.length;
    if (splitsWordOrNumber(haystack.text, at, end)) continue;
    const start = haystack.origin[at] ?? 0;
    const last = haystack.origin[end - 1] ?? start;
    const stop = last + (content.codePointAt(last)! > 0xffff ? 2 : 1);
    if (needle.length >= MIN_QUOTE_CHARS || isWholeCell(content, start, stop)) return { start, end: stop };
  }
  return null;
}

/**
 * A quote from a wide table may leave out cells in the middle. Every cell given must be a whole
 * cell of the same row, in order. Only those cells count as quoted; the gaps are shown as "…".
 */
function locateCells(content: string, quote: string): Located | null {
  const same = (s: string) => normalise(s).text.trim();
  const wanted = quote.split('|').map(same).filter((c) => c && c !== '…' && c !== '...');
  if (wanted.length < 2) return null;
  let start = 0;
  for (const row of content.split('\n')) {
    const shown: string[] = [];
    let next = 0;
    let previous = -1;
    for (const [i, cell] of row.split('|').entries()) {
      if (next === wanted.length || same(cell) !== wanted[next]) continue;
      if (next > 0 && i > previous + 1) shown.push('…');
      shown.push(cell.trim());
      previous = i;
      next++;
    }
    if (next === wanted.length) return { start, end: start + row.length, cells: shown.join(' | ') };
    start += row.length + 1;
  }
  return null;
}

/** Lower-cased text with one space per gap, plus the original offset of every character. */
function normalise(input: string): { text: string; origin: number[] } {
  let text = '';
  const origin: number[] = [];
  let offset = 0;
  for (const char of input) {
    for (const c of simplify(char)) {
      if (c === ' ' && (text === '' || text.endsWith(' '))) continue;
      text += c;
      origin.push(offset);
    }
    offset += char.length;
  }
  return { text, origin };
}

function simplify(char: string): string {
  if (/[\u00AD\u200B-\u200D\u2060\uFEFF]/.test(char)) return '';
  if (/[\s|]/.test(char)) return ' ';
  if (/[‘’‚‛′`]/.test(char)) return "'";
  if (/[“”„‟″«»]/.test(char)) return '"';
  if (/[‐‑‒–—―−]/.test(char)) return '-';
  return char.normalize('NFKC').toLowerCase();
}

/** "200" must not match inside "1,200", nor "lawful" inside "unlawful". */
function splitsWordOrNumber(text: string, start: number, end: number): boolean {
  const joins = (left: string, right: string) => {
    if (/[\p{L}\p{N}]$/u.test(left) && /^[\p{L}\p{N}]/u.test(right)) return true;
    return (/\d$/.test(left) && /^[.,]\d/.test(right)) || (/\d[.,]$/.test(left) && /^\d/.test(right));
  };
  const cut = (at: number) => joins(text.slice(Math.max(0, at - 2), at), text.slice(at, at + 2));
  return cut(start) || cut(end);
}

function isWholeCell(content: string, start: number, end: number): boolean {
  const before = content.slice(0, start).trimEnd();
  const after = content.slice(end).trimStart();
  const newlineBefore = /\n\s*$/.test(content.slice(0, start));
  const newlineAfter = /^\s*\n/.test(content.slice(end));
  const opens = before === '' || newlineBefore || /[|:]$/.test(before);
  const closes = after === '' || newlineAfter || after.startsWith('|');
  return opens && closes;
}

// ---- numbers

/** Numbers in `text` that appear nowhere in `evidence`. The model may not calculate. */
export function unsupportedNumbers(text: string, evidence: string[]): string[] {
  const known = new Set<string>();
  for (const passage of evidence) {
    const plain = passage.normalize('NFKC');
    for (const token of numbersIn(plain)) for (const reading of readings(token)) known.add(reading);
    // Some languages group digits with spaces: "1 200".
    for (const [spaced] of plain.matchAll(/(?<!\d)\d{1,3}(?: \d{3})+(?!\d)/g)) known.add(spaced.replaceAll(' ', ''));
  }
  return numbersIn(text.normalize('NFKC')).filter((token) => !readings(token).some((r) => known.has(r)));
}

function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,']\d+)*/g) ?? [];
}

/** "1.200" is twelve hundred in Berlin and one-point-two in Boston, so keep both readings. */
function readings(token: string): string[] {
  const digits = token.replaceAll("'", '');
  const separators = digits.match(/[.,]/g) ?? [];
  if (separators.length === 0) return [canonical(digits, '')];

  const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','));
  const whole = digits.slice(0, last).replace(/[.,]/g, '');
  const tail = digits.slice(last + 1);
  const asDecimal = canonical(whole, tail);
  const asGrouped = canonical(whole + tail, '');

  if (new Set(separators).size > 1) return [asDecimal];
  if (separators.length > 1) return [asGrouped];
  return tail.length === 3 ? [asGrouped, asDecimal] : [asDecimal];
}

function canonical(whole: string, fraction: string): string {
  const w = whole.replace(/^0+(?=\d)/, '');
  const f = fraction.replace(/0+$/, '');
  return f ? `${w}.${f}` : w;
}
