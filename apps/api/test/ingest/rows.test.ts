import { describe, expect, it } from 'vitest';
import type { Item } from '../../src/ingest/pdf/geometry';
import { buildRows } from '../../src/ingest/pdf/rows';

const item = (text: string, x: number, x1: number): Item => ({ text, x, x1, y: 100, size: 6, bold: false, box: [x, 94, x1, 100] });

describe('buildRows', () => {
  it('keeps a decimal point drawn on its own after a run of leader dots', () => {
    const rows = buildRows([item('1954', 42, 52), item('...................', 54, 79), item('.', 92, 93), item('953', 93, 101), item('............', 106, 122)], 1);
    expect(rows[0]!.segments.map((s) => s.text)).toEqual(['1954', '.953']);
  });

  it('keeps the space after a raised ordinal', () => {
    const rows = buildRows([item('65', 10, 22), { ...item('th', 22, 32), size: 4, y: 97, trails: true }, item('Birthday', 32, 70)], 1);
    expect(rows[0]!.segments.map((s) => s.text)).toEqual(['65th Birthday']);
  });
});
