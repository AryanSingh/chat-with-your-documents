import { describe, expect, it } from 'vitest';
import { detectKind, ingest, UnreadableFile } from '../../src/ingest/index';
import type { IngestResult } from '../../src/ingest/types';
import { LONG_REPORT_PAGES, OSPREY, prices, regions } from '../fixtures/data';
import { newDoc, row, write, type Column } from '../fixtures/draw';
import { fixture } from './helpers';

const read = async (name: string) => ingest(await fixture(name), 'pdf');
const linesOf = (r: IngestResult) =>
  r.chunks.flatMap((c) => c.lines.map((l) => ({ ...l, text: c.content.slice(l.start, l.end), heading: c.heading })));
const textOf = async (name: string) => linesOf(await read(name)).map((l) => l.text);

describe('PDF tables', () => {
  it('writes each cell of a ruled table with its column name', async () => {
    const lines = linesOf(await read('price-table.pdf'));
    for (const [plan, monthly, annual, users] of prices) {
      expect(lines.map((l) => l.text)).toContain(`Plan: ${plan} | Monthly: ${monthly} | Annual: ${annual} | Users: ${users}`);
    }
    const pro = lines.find((l) => l.text.startsWith('Plan: Pro'))!;
    expect(pro.page).toBe(1);
    expect(pro.heading).toBe('Pricing');
    const [x0, y0, x1, y1] = pro.bbox!;
    expect(x0).toBeCloseTo(64, 0);
    expect(y0).toBeGreaterThan(170);
    expect(y1).toBeLessThan(195);
    expect(x1).toBeGreaterThan(440);
  });

  it('keeps headers on continuation pages that do not reprint them, and drops running headers', async () => {
    const result = await read('multipage-table.pdf');
    const lines = linesOf(result).map((l) => l.text);
    expect(result.pageCount).toBe(3);
    for (const { region, q } of regions) {
      expect(lines).toContain(`Region: ${region} | Q1: ${q[0]} | Q2: ${q[1]} | Q3: ${q[2]} | Q4: ${q[3]}`);
    }
    expect(lines.join('\n')).not.toMatch(/Acme Regional|Page \d of/);
  });

  it('reads a grouped header, empty cells and detached currency signs', async () => {
    const lines = await textOf('financial.pdf');
    const h = ['Three months 2024', 'Three months 2023', 'Twelve months 2024', 'Twelve months 2023'];
    const expected = (label: string, v: string[]) =>
      [label, ...v.map((x, i) => (x ? `${h[i]}: ${x}` : ''))].filter(Boolean).join(' | ');
    expect(lines).toContain(expected('Revenue', ['$ 1,200', '$ 1,100', '$ 4,800', '$ 4,400']));
    expect(lines).toContain(expected('Cost of sales', ['(400)', '(380)', '(1,600)', '(1,520)']));
    expect(lines).toContain('Operating expenses:');
    expect(lines).toContain(expected('Restructuring', ['55', '', '55', '']));
    expect(lines).toContain(expected('Gain on disposal', ['', '12', '', '12']));
    expect(lines).toContain(expected('Net income', ['$ 595', '$ 592', '$ 2,545', '$ 2,332']));
  });

  it('joins wrapped cells and multi-line headers', async () => {
    const lines = await textOf('wrapped-cells.pdf');
    expect(lines).toContain('Requirement: Respond to priority one incidents | Owner: Support desk | Response days: 1');
    expect(lines).toContain('Requirement: Publish the post-incident review | Owner: Engineering leadership | Response days: 10');
    expect(lines).toContain('Requirement: Rotate access keys | Owner: Security | Response days: 90');
  });

  it('reads tables on rotated and sideways pages', async () => {
    const lines = linesOf(await read('rotated.pdf'));
    for (const page of [1, 2]) {
      expect(lines.filter((l) => l.page === page).map((l) => l.text)).toContain('Vessel: Borealis | Berth: 7 | Tonnage: 8,200');
    }
  });

  it('does not guess when header and data columns do not line up', async () => {
    const { pdf, regular, bold } = await newDoc();
    const page = pdf.addPage([595, 842]);
    row(page, bold, [{ x: 120 }, { x: 330 }], ['Alpha', 'Beta'], 100);
    const columns: Column[] = [{ x: 60 }, { x: 220 }, { x: 400 }];
    for (let i = 0; i < 4; i++) row(page, regular, columns, [`1${i}`, `2${i}`, `3${i}`], 120 + i * 16);
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    expect(lines).toContain('11 | 21 | 31');
    expect(lines.join('\n')).not.toMatch(/Alpha:|Beta:/);
  });

  it('accepts a reprinted header and does not repeat it as data', async () => {
    const { pdf, regular, bold } = await newDoc();
    const columns: Column[] = [{ x: 60 }, { x: 300 }];
    for (const p of [0, 1]) {
      const page = pdf.addPage([595, 842]);
      row(page, bold, columns, ['Code', 'Meaning'], 80);
      for (let i = 0; i < 5; i++) row(page, regular, columns, [`K${p}${i}`, String(100 * p + i)], 100 + i * 16);
    }
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    expect(lines).toContain('Code: K14 | Meaning: 104');
    expect(lines.join('\n')).not.toContain('Code: Code');
  });
});

describe('PDF prose', () => {
  it('reads two columns one after the other, not as a table', async () => {
    const lines = await textOf('two-column.pdf');
    const sides = lines.map((t) => /^(left|right) line/.exec(t)?.[1]).filter(Boolean);
    expect(sides).toEqual([...Array(30).fill('left'), ...Array(30).fill('right')]);
    expect(lines.join('\n')).not.toContain(' | ');
  });

  it('joins words hyphenated at a line break', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    write(page, regular, 'The warranty covers manufac-', 60, 100);
    write(page, regular, 'turing defects for two years.', 60, 112);
    const text = (await ingest(await pdf.save(), 'pdf')).chunks[0]!.content;
    expect(text).toContain('manufacturing');
  });

  it('finds a sentence deep in a long report on the right page', async () => {
    const result = await read('long-report.pdf');
    expect(result.pageCount).toBe(LONG_REPORT_PAGES);
    const lines = linesOf(result);
    expect(lines.filter((l) => l.text.includes('Osprey')).map((l) => [l.text, l.page])).toEqual([[OSPREY, 143]]);
    expect(lines.filter((l) => l.text.includes('Northwind Group'))).toEqual([]);
    expect(lines.find((l) => l.text.startsWith('Site: Site 144-3'))?.text).toBe('Site: Site 144-3 | Headcount: 66 | Spend: 246.50');
  });
});

describe('PDFs that cannot be read', () => {
  it.each([
    ['scanned.pdf', /scan/i],
    ['encrypted.pdf', /password/i],
    ['corrupt.pdf', /read/i],
  ])('%s', async (name, message) => {
    const error = await read(name).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnreadableFile);
    expect((error as Error).message).toMatch(message);
  });

  it('refuses a renamed image and an empty file', async () => {
    const image = await fixture('renamed-image.pdf');
    expect(() => detectKind(image, 'renamed-image.pdf')).toThrow(/PDF/);
    const empty = await fixture('empty.txt');
    expect(() => detectKind(empty, 'empty.txt')).toThrow(/empty/);
  });

  it('refuses more than 1000 pages and says the limit', async () => {
    const { pdf } = await newDoc();
    for (let i = 0; i < 1001; i++) pdf.addPage([100, 100]);
    await expect(ingest(await pdf.save(), 'pdf')).rejects.toThrow(/1,000/);
  });

  it('lists pages without text', async () => {
    const result = await read('partly-scanned.pdf');
    expect(result.pagesWithoutText).toEqual([2]);
    expect(result.pageCount).toBe(3);
  });
});
