import { describe, expect, it } from 'vitest';
import { chooseContext, type Candidate } from '../../src/answer/context.js';

const chunk = (ordinal: number, over: Partial<Candidate> = {}): Candidate => ({
  id: `c${ordinal}`, versionId: 'v', ordinal, kind: 'text', heading: 'Intro', content: 'x'.repeat(100), ...over,
});
const table = (ordinal: number, over: Partial<Candidate> = {}) => chunk(ordinal, { kind: 'table', heading: 'Table 9', ...over });
const ids = (chosen: Candidate[]) => chosen.map((c) => c.ordinal);

describe('chooseContext', () => {
  it('adds the passage before and after each hit', () => {
    const all = [1, 2, 3, 4, 5].map((n) => chunk(n));
    expect(ids(chooseContext(['c3'], all, 10_000))).toEqual([2, 3, 4]);
  });

  it('completes a table when any part of it is hit: the title matches one part, the row sits in another', () => {
    const all = [chunk(1), ...[2, 3, 4, 5, 6, 7].map((n) => table(n)), chunk(8), chunk(9)];
    expect(ids(chooseContext(['c2'], all, 10_000))).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('does not run on into the next table or another document', () => {
    const all = [table(1), table(2), table(3), table(4, { heading: 'Table 10' }), table(5, { heading: 'Table 10' }), table(2, { id: 'other', versionId: 'w' })];
    expect(ids(chooseContext(['c1'], all, 10_000))).toEqual([1, 2, 3]);
  });

  it('when space runs out, keeps hits first, then the tables of the best hits', () => {
    const all = [...[1, 2, 3, 4].map((n) => table(n)), ...[11, 12, 13, 14].map((n) => table(n, { heading: 'Table 11' }))];
    expect(ids(chooseContext(['c11', 'c1'], all, 500))).toEqual([1, 11, 12, 13, 14]);
  });

  it('never exceeds the budget and never repeats a passage', () => {
    const all = Array.from({ length: 30 }, (_, n) => table(n));
    const chosen = chooseContext(['c3', 'c4', 'c5'], all, 1_000);
    expect(chosen).toHaveLength(10);
    expect(new Set(ids(chosen)).size).toBe(10);
  });
});
