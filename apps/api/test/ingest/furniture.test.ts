import { expect, it } from 'vitest';
import { dropRunningRows, type Page } from '../../src/ingest/pdf/furniture';
import { rowText, type Row } from '../../src/ingest/pdf/geometry';

const row = (text: string, y: number) =>
  ({ y, size: 10, segments: [{ text, x: 50, x1: 300, size: 10, bold: false }] }) as unknown as Row;
const page = (number: number): Page => ({
  number, width: 600, height: 800, rules: [], walls: [],
  rows: [row('Acme statement', 30), row(`Body ${number}a`, 200), row(`Body ${number}b`, 400), row(`Body ${number}c`, 600), row('Total due: 410', 750), row(`Page ${number}`, 770)],
});

it('removes repeated headers and footers but never the only copy of what they say', () => {
  const pages = [1, 2, 3].map(page);
  dropRunningRows(pages);
  // Kept at the very top and very bottom, where it cannot split a table that crosses pages.
  expect(pages.map((p) => p.rows.map(rowText))).toEqual([
    ['Acme statement', 'Body 1a', 'Body 1b', 'Body 1c'],
    ['Body 2a', 'Body 2b', 'Body 2c'],
    ['Body 3a', 'Body 3b', 'Body 3c', 'Total due: 410'],
  ]);
});
