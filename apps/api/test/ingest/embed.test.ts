import { monitorEventLoopDelay } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { embed } from '../../src/ingest/index';

const cosine = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);

// Uses the real model; the first run downloads it (about 35 MB) into MODEL_CACHE_DIR or <repo>/.models.
describe('embed', { timeout: 300_000 }, () => {
  it('returns normalised 384-dimension vectors that rank the relevant passage first', async () => {
    const passages = await embed(['The Pro plan costs 49 euros per month.', 'Penguins live in the southern hemisphere.'], 'passage');
    const [query] = await embed(['How much is the Pro plan?'], 'query');
    expect(passages).toHaveLength(2);
    for (const v of [...passages, query!]) {
      expect(v).toHaveLength(384);
      expect(cosine(v, v)).toBeCloseTo(1, 4);
    }
    expect(cosine(query!, passages[0]!)).toBeGreaterThan(cosine(query!, passages[1]!) + 0.2);
  });

  it('gives a query a different vector from the same words as a passage', async () => {
    const [q] = await embed(['refund policy'], 'query');
    const [p] = await embed(['refund policy'], 'passage');
    expect(cosine(q!, p!)).toBeLessThan(0.999);
  });

  it('keeps order across batches', async () => {
    const texts = Array.from({ length: 70 }, (_, i) => `Item number ${i}`);
    const all = await embed(texts, 'passage');
    const [last] = await embed([texts[69]!], 'passage');
    expect(all).toHaveLength(70);
    expect(cosine(all[69]!, last!)).toBeGreaterThan(0.99);
  });

  it('does not freeze the server while a large document is embedded', async () => {
    await embed(['warm up'], 'passage');
    const delay = monitorEventLoopDelay({ resolution: 10 });
    delay.enable();
    await embed(Array.from({ length: 64 }, () => 'The lessor shall repaint all common areas. '.repeat(25)), 'passage');
    delay.disable();
    expect(delay.max / 1e6).toBeLessThan(250);
  });

  it('returns nothing for nothing', async () => {
    expect(await embed([], 'passage')).toEqual([]);
  });
});
