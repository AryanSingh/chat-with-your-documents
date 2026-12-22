import { describe, expect, it } from 'vitest';
import { detectKind, ingest, UnreadableFile } from '../../src/ingest/index';
import type { IngestResult } from '../../src/ingest/types';
import { LONG_REPORT_PAGES, OSPREY, prices, regions } from '../fixtures/data';
import { newDoc, row, rule, write, type Column } from '../fixtures/draw';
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

  it('keeps headers on continuation pages that do not reprint them, and keeps one copy of a running header', async () => {
    const result = await read('multipage-table.pdf');
    const lines = linesOf(result).map((l) => l.text);
    expect(result.pageCount).toBe(3);
    for (const { region, q } of regions) {
      expect(lines).toContain(`Region: ${region} | Q1: ${q[0]} | Q2: ${q[1]} | Q3: ${q[2]} | Q4: ${q[3]}`);
    }
    expect(linesOf(result).filter((l) => l.text.includes('Acme Regional')).map((l) => l.page)).toEqual([1]);
    expect(lines.join('\n')).not.toMatch(/Page \d of/);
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

  it('uses the rule under an off-centre group title to find the columns it covers', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    const columns: Column[] = [{ x: 40 }, ...[180, 240, 300, 360, 420, 480].map((x) => ({ x, align: 'right' as const }))];
    write(page, regular, '2025', 215, 80);
    write(page, regular, '2026', 330, 80);
    rule(page, 160, 245, 84);
    rule(page, 270, 485, 84);
    row(page, regular, columns, ['', 'Q3', 'Q4', 'Q1', 'Q2', 'Q3', 'Q4'], 96);
    row(page, regular, columns, ['Loans', '11', '12', '13', '14', '15', '16'], 112);
    row(page, regular, columns, ['Cards', '21', '22', '23', '24', '25', '26'], 124);
    // 2025 covers two columns and 2026 four: nothing but the rules says so.
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    expect(lines).toContain('Loans | 2025 Q3: 11 | 2025 Q4: 12 | 2026 Q1: 13 | 2026 Q2: 14 | 2026 Q3: 15 | 2026 Q4: 16');
  });

  it('splits tightly set year titles by the columns under them', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    write(page, regular, 'Median', 192, 68);
    write(page, regular, 'Range', 250, 68);
    write(page, regular, 'Variable', 70, 80);
    // Year titles 6 pt apart: closer than words usually are when set as separate runs.
    ['2024', '2025', '2024', '2025'].forEach((year, i) => write(page, regular, year, 180 + i * 28, 88));
    const columns: Column[] = [{ x: 40 }, ...[201, 229, 257, 285].map((x) => ({ x, align: 'right' as const }))];
    rule(page, 178, 231, 72);
    rule(page, 234, 290, 72);
    row(page, regular, columns, ['Real GDP', '2.0', '2.1', '1.8', '2.6'], 110);
    row(page, regular, columns, ['Inflation', '2.3', '2.4', '2.1', '2.7'], 124);
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    expect(lines).toContain('Variable: Real GDP | Median 2024: 2.0 | Median 2025: 2.1 | Range 2024: 1.8 | Range 2025: 2.6');
  });

  it('ignores dot leaders drawn one dot at a time', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    const columns: Column[] = [{ x: 40 }, { x: 400, align: 'right' }, { x: 470, align: 'right' }];
    row(page, regular, columns, ['Household', '2022', '2023'], 80);
    [['All', '77,540', '80,610'], ['Family', '99,250', '102,800']].forEach((cells, r) => {
      row(page, regular, columns, cells, 100 + r * 14);
      for (let x = 90; x < 340; x += 9) write(page, regular, '.', x, 100 + r * 14);
    });
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    expect(lines).toContain('Household: Family | 2022: 99,250 | 2023: 102,800');
  });

  it('keeps the total row above an outdented section title in the table', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    const columns: Column[] = [{ x: 72 }, { x: 400, align: 'right' }, { x: 470, align: 'right' }];
    row(page, regular, columns, ['All households', '131,400', '77,540'], 100);
    write(page, regular, 'Type of Household', 53, 112);
    row(page, regular, columns, ['Family', '84,330', '99,250'], 124);
    row(page, regular, columns, ['Nonfamily', '47,100', '47,250'], 136);
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    expect(lines).toContain('All households | 131,400 | 77,540');
    expect(lines).toContain('Type of Household');
  });

  it('names columns under stacked, wrapped titles and repeats caption and titles in every chunk', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    write(page, regular, 'Table 7. Receipts and outlays, 1959-2025', 180, 50);
    write(page, regular, '[Billions of dollars; fiscal years]', 210, 64);
    write(page, regular, 'On-budget', 225, 82);
    rule(page, 165, 332, 86);
    write(page, regular, 'Civil-', 370, 82);
    write(page, regular, 'Civilian', 165, 96);
    write(page, regular, 'ian popu-', 370, 94);
    write(page, regular, 'Fiscal year', 40, 108);
    write(page, regular, 'receipts', 165, 108);
    write(page, regular, 'Outlays', 290, 108);
    write(page, regular, 'lation', 370, 108);
    const columns: Column[] = [{ x: 40 }, ...[200, 325, 405].map((x) => ({ x, align: 'right' as const }))];
    for (let i = 0; i < 90; i++) row(page, regular, columns, [String(1900 + i), `${100 + i}.5`, `${200 + i}.5`, `${300 + i}.5`], 140 + i * 7.6, 7);
    const { chunks } = await ingest(await pdf.save(), 'pdf');
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) {
      expect(c.content).toContain('[Billions of dollars; fiscal years]');
      expect(c.content).toContain('On-budget');
      expect(c.heading).toBe('Table 7. Receipts and outlays, 1959-2025');
      for (const l of c.lines) expect(l.end).toBeGreaterThan(l.start);
    }
    const all = chunks.map((c) => c.content).join('\n');
    expect(all).toContain('Fiscal year: 1900 | On-budget Civilian receipts: 100.5 | On-budget Outlays: 200.5 | Civilian population: 300.5');
  });

  it('reads cells boxed by rules as one row and keeps raised letters in their line', async () => {
    const { pdf, bold, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    const columns: Column[] = [{ x: 60 }, { x: 260 }, { x: 400 }];
    rule(page, 55, 480, 84);
    row(page, bold, columns, ['', '75 Percent', '50 Percent'], 96);
    rule(page, 55, 480, 102);
    row(page, regular, columns, ['Until the month after your', '$0.3250', '$1.0350'], 114);
    write(page, regular, '65', 60, 126);
    write(page, regular, 'th', 60 + regular.widthOfTextAtSize('65', 10), 121.5, 6.5);
    write(page, regular, 'birthday', 60 + regular.widthOfTextAtSize('65', 10) + regular.widthOfTextAtSize('th ', 6.5), 126);
    write(page, regular, 'monthly', 400, 138);
    rule(page, 55, 480, 144);
    row(page, regular, columns, ['Starting afterwards', 'No cost', '$0.71'], 156);
    rule(page, 55, 480, 164);
    const text = (await ingest(await pdf.save(), 'pdf')).chunks.map((c) => c.content).join('\n');
    expect(text).toContain('Until the month after your 65th birthday | 75 Percent: $0.3250 | 50 Percent: $1.0350 monthly');
  });

  it('takes group titles from the drawn cell walls, however the title is placed', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    const wall = (x: number, y0: number, y1: number) => page.drawLine({ start: { x, y: 842 - y0 }, end: { x, y: 842 - y1 }, thickness: 0.5 });
    for (const x of [150, 390, 480]) wall(x, 70, 130);
    for (const x of [230, 310]) wall(x, 90, 130);
    write(page, regular, 'Year', 80, 100);
    // Off centre on purpose: only the walls say that it covers the first three columns.
    write(page, regular, 'On-budget', 160, 82);
    write(page, regular, 'Receipts', 170, 104);
    write(page, regular, 'Outlays', 250, 104);
    write(page, regular, 'Surplus', 330, 104);
    write(page, regular, 'Debt', 420, 104);
    const columns: Column[] = [{ x: 60 }, ...[215, 295, 375, 465].map((x) => ({ x, align: 'right' as const }))];
    for (let i = 0; i < 4; i++) row(page, regular, columns, [`Item ${i}`, `1${i}.5`, `2${i}.5`, `3${i}.5`, `4${i}.5`], 140 + i * 12);
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    expect(lines).toContain('Year: Item 0 | On-budget Receipts: 10.5 | On-budget Outlays: 20.5 | On-budget Surplus: 30.5 | Debt: 40.5');
  });

  it('keeps per-page totals that only look like page numbers, and still drops real page numbers', async () => {
    const { pdf, regular } = await newDoc();
    ['410', '975', '120'].forEach((due, i) => {
      const page = pdf.addPage([595, 842]);
      write(page, regular, `Statement for account ${'ABC'[i]} covering the monthly charges.`, 60, 300);
      write(page, regular, `Closing balance due: ${due}`, 60, 800);
      write(page, regular, `Acme Billing ${i + 7}`, 400, 820);
    });
    const text = (await ingest(await pdf.save(), 'pdf')).chunks.map((c) => c.content).join('\n');
    for (const due of ['410', '975', '120']) expect(text).toContain(`Closing balance due: ${due}`);
    expect(text).not.toContain('Acme Billing');
  });

  it('reads two short columns of prose one after the other, not as a table', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    const left = ['Austin employees', 'Employees in Austin may claim', 'home internet costs up to fifty', 'dollars each month with receipts', 'approved by their direct manager.'];
    const right = ['Pune contractors', 'Contractors in Pune are not able', 'to claim any internet costs and', 'must include them in the daily', 'rate agreed in their contract.'];
    left.forEach((text, i) => write(page, regular, text, 60, 100 + i * 14));
    right.forEach((text, i) => write(page, regular, text, 320, 100 + i * 14));
    const text = (await ingest(await pdf.save(), 'pdf')).chunks.map((c) => c.content).join(' ').replace(/\s+/g, ' ');
    expect(text).toContain(left.join(' ').replace('Austin employees ', ''));
    expect(text).toContain(right.join(' ').replace('Pune contractors ', ''));
    expect(text).not.toContain('|');
  });

  it.each(['above', 'below'])('repeats a unit line %s the table title in every chunk', async (where) => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    const title = 'Table 3. Revenue by region';
    const unit = 'All amounts in thousands.';
    write(page, regular, 'The figures for the year are set out in the table that follows.', 60, 50);
    (where === 'above' ? [unit, title] : [title, unit]).forEach((text, i) => write(page, regular, text, 60, 80 + i * 14));
    const columns: Column[] = [{ x: 60 }, { x: 300, align: 'right' }, { x: 420, align: 'right' }];
    row(page, regular, columns, ['Region', '2023', '2024'], 115);
    for (let i = 0; i < 80; i++) row(page, regular, columns, [`Region ${i}`, `${4200 + i}`, `${5200 + i}`], 130 + i * 8.5, 7);
    const { chunks } = await ingest(await pdf.save(), 'pdf');
    const tables = chunks.filter((c) => c.content.includes('Region 1'));
    expect(chunks.filter((c) => c.content.includes('2023:')).length).toBeGreaterThan(1);
    for (const c of chunks.filter((x) => x.content.includes('2023:'))) {
      expect(c.content).toContain(unit);
      expect(c.content).toContain(title);
    }
    expect(tables.length).toBeGreaterThan(0);
  });

  it('does not fold a section label into the row above it', async () => {
    const { pdf, regular, bold } = await newDoc();
    const page = pdf.addPage([595, 842]);
    const columns: Column[] = [{ x: 60 }, { x: 300, align: 'right' }];
    row(page, bold, columns, ['Loan', 'Rate'], 80);
    row(page, regular, [{ x: 72 }, columns[1]!], ['60-month', '7.5'], 100);
    row(page, regular, [{ x: 72 }, columns[1]!], ['72-month', '7.8'], 112);
    write(page, regular, 'Credit card plans', 60, 124);
    row(page, regular, [{ x: 72 }, columns[1]!], ['All accounts', '21.2'], 148);
    row(page, regular, [{ x: 72 }, columns[1]!], ['Assessed interest', '22.4'], 172);
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    expect(lines).toContain('Loan: 72-month | Rate: 7.8');
    expect(lines).toContain('Credit card plans');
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

  it('survives a line made only of dots', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    write(page, regular, 'Sign here', 60, 100);
    write(page, regular, '. . . . . . . . . .', 60, 130);
    write(page, regular, 'Date', 60, 160);
    const text = (await ingest(await pdf.save(), 'pdf')).chunks[0]!.content;
    expect(text).toContain('Date');
  });

  it('keeps a raised exponent apart from the digits it follows', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    write(page, regular, 'Cost was 1.8 x 10', 60, 100);
    write(page, regular, '20', 60 + regular.widthOfTextAtSize('Cost was 1.8 x 10', 10), 96, 7);
    const text = (await ingest(await pdf.save(), 'pdf')).chunks[0]!.content;
    expect(text).toContain('10^20');
  });

  it('reads two columns that sit under a full-width form on the same page', async () => {
    const { pdf, regular } = await newDoc();
    const page = pdf.addPage([595, 842]);
    for (let i = 0; i < 20; i++) write(page, regular, `Field ${i}: a long instruction that runs the whole way across the page to the other side`, 60, 80 + i * 14);
    for (let i = 0; i < 14; i++) {
      write(page, regular, `left ${i} words flow down this column`, 50, 420 + i * 12, 9);
      write(page, regular, `right ${i} words flow down this column`, 315, 420 + i * 12, 9);
    }
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text);
    const sides = lines.map((t) => /^(left|right) \d/.exec(t)?.[1]).filter(Boolean);
    expect(sides).toEqual([...Array(14).fill('left'), ...Array(14).fill('right')]);
  });

  it('does not merge two lines through a larger heading in the other column', async () => {
    const { pdf, regular, bold } = await newDoc();
    const page = pdf.addPage([595, 842]);
    write(page, regular, 'New clause three has been added to this form for entities', 320, 100);
    write(page, bold, 'What is New', 50, 104, 14);
    write(page, regular, 'required to complete this line to show that it has partners', 312, 109);
    const lines = linesOf(await ingest(await pdf.save(), 'pdf')).map((l) => l.text).join('\n');
    expect(lines).toContain('New clause three has been added to this form for entities');
    expect(lines).toContain('required to complete this line to show that it has partners');
  });

  it('does not turn section numbers and run-in headings into a table', async () => {
    const { pdf, regular, bold } = await newDoc();
    const page = pdf.addPage([595, 842]);
    write(page, bold, '3.1', 60, 100);
    write(page, bold, 'Encoder and Decoder Stacks', 95, 100);
    write(page, bold, 'Encoder:', 60, 116);
    write(page, regular, 'The encoder is composed of a stack of identical layers.', 125, 116);
    const text = (await ingest(await pdf.save(), 'pdf')).chunks.map((c) => c.content).join('\n');
    expect(text).not.toContain(' | ');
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
    expect(lines.filter((l) => l.text.includes('Northwind Group')).map((l) => l.page)).toEqual([1]);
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
