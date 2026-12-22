/** Regenerates test/fixtures/files. Deterministic: `npx tsx apps/api/test/fixtures/generate.ts`. */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { degrees, type PDFDocument, type PDFPage } from 'pdf-lib';
import { makeZip } from '../ingest/helpers';
import { LONG_REPORT_PAGES, OSPREY, prices, regions } from './data';
import { A4, newDoc, row, rule, write, writeSideways, type Column, type Fonts } from './draw';

const OUT = new URL('./files/', import.meta.url);
const save = (name: string, bytes: Uint8Array | string) => writeFile(new URL(name, OUT), bytes);
const savePdf = async (name: string, pdf: PDFDocument) => save(name, await pdf.save());
const addPage = (pdf: PDFDocument) => pdf.addPage([A4.width, A4.height]);

async function priceTable() {
  const { pdf, regular, bold } = await newDoc();
  const page = addPage(pdf);
  write(page, bold, 'Pricing', 60, 70, 18);
  write(page, regular, 'All prices are in euros and exclude tax.', 60, 100);
  const columns: Column[] = [{ x: 64 }, { x: 250, align: 'right' }, { x: 350, align: 'right' }, { x: 450, align: 'right' }];
  rule(page, 60, 460, 122);
  row(page, bold, columns, ['Plan', 'Monthly', 'Annual', 'Users'], 138);
  rule(page, 60, 460, 146);
  prices.forEach((cells, i) => {
    row(page, regular, columns, cells, 164 + i * 22);
    rule(page, 60, 460, 172 + i * 22);
  });
  write(page, regular, 'Annual plans are billed once a year.', 60, 260);
  await savePdf('price-table.pdf', pdf);
}

async function multipageTable() {
  const { pdf, regular, bold } = await newDoc();
  const columns: Column[] = [{ x: 60 }, ...[230, 310, 390, 470].map((x) => ({ x, align: 'right' as const }))];
  const perPage = 32;
  const pages = Math.ceil(regions.length / perPage);
  for (let p = 0; p < pages; p++) {
    const page = addPage(pdf);
    write(page, regular, 'Acme Regional Revenue Report', 60, 36, 9);
    write(page, regular, `Page ${p + 1} of ${pages}`, 270, 815, 9);
    let y = 80;
    if (p === 0) {
      write(page, bold, 'Revenue by region', 60, y, 16);
      row(page, bold, columns, ['Region', 'Q1', 'Q2', 'Q3', 'Q4'], 110);
      y = 130;
    }
    for (const { region, q } of regions.slice(p * perPage, (p + 1) * perPage)) {
      row(page, regular, columns, [region, ...q], y);
      y += 20;
    }
  }
  await savePdf('multipage-table.pdf', pdf);
}

const SUBJECTS = ['The committee', 'Our auditors', 'The regional team', 'Management', 'The board', 'Each supplier'];
const VERBS = ['reviewed', 'approved', 'postponed', 'measured', 'documented', 'questioned'];
const OBJECTS = ['the maintenance schedule', 'the staffing plan', 'the warehouse lease', 'the training budget', 'the safety audit'];
const ENDINGS = ['during the spring session.', 'after consulting local offices.', 'without further changes.', 'for the coming year.'];
const pick = (list: string[], n: number) => list[n % list.length]!;
const sentence = (n: number) =>
  `${pick(SUBJECTS, n)} ${pick(VERBS, Math.floor(n / 6))} ${pick(OBJECTS, Math.floor(n / 7))} ${pick(ENDINGS, Math.floor(n / 11))}`;

async function longReport() {
  const { pdf, regular, bold } = await newDoc();
  for (let p = 1; p <= LONG_REPORT_PAGES; p++) {
    const page = addPage(pdf);
    write(page, regular, 'Northwind Group Annual Review', 60, 36, 9);
    write(page, regular, String(p), 290, 815, 9);
    write(page, bold, `Section ${p}: ${pick(OBJECTS, p).slice(4)}`, 60, 75, 14);
    let y = 105;
    for (let i = 0; i < 12; i++, y += 14) write(page, regular, sentence(p * 31 + i * 17), 60, y);
    if (p === 143) write(page, regular, OSPREY, 60, (y += 14));
    if (p % 3 === 0) {
      const columns: Column[] = [{ x: 60 }, { x: 300, align: 'right' }, { x: 400, align: 'right' }];
      row(page, bold, columns, ['Site', 'Headcount', 'Spend'], y + 30);
      for (let r = 0; r < 6; r++) {
        row(page, regular, columns, [`Site ${p}-${r + 1}`, String(20 + ((p * 13 + r * 7) % 80)), `${100 + p + r}.50`], y + 48 + r * 16);
      }
    }
  }
  await savePdf('long-report.pdf', pdf);
}

/** A borderless statement: unlabelled first column, grouped header, "$" set apart, empty cells. */
async function financial() {
  const { pdf, regular, bold } = await newDoc();
  const page = addPage(pdf);
  write(page, bold, 'Consolidated results', 60, 70, 14);
  const columns: Column[] = [{ x: 60 }, ...[300, 370, 440, 510].map((x) => ({ x, align: 'right' as const }))];
  write(page, bold, 'Three months', 282, 100);
  write(page, bold, 'Twelve months', 420, 100);
  row(page, bold, columns, ['', '2024', '2023', '2024', '2023'], 114);
  const rows = [
    ['Revenue', '1,200', '1,100', '4,800', '4,400'],
    ['Cost of sales', '(400)', '(380)', '(1,600)', '(1,520)'],
    ['Operating expenses:', '', '', '', ''],
    ['Research', '150', '140', '600', '560'],
    ['Restructuring', '55', '', '55', ''],
    ['Gain on disposal', '', '12', '', '12'],
    ['Net income', '595', '592', '2,545', '2,332'],
  ];
  rows.forEach((cells, i) => row(page, regular, columns, cells, 132 + i * 14));
  for (const y of [132, 216]) for (const x of [252, 322, 392, 462]) write(page, regular, '$', x, y);
  await savePdf('financial.pdf', pdf);
}

async function wrappedCells() {
  const { pdf, regular, bold } = await newDoc();
  const page = addPage(pdf);
  const columns: Column[] = [{ x: 64 }, { x: 260 }, { x: 440, align: 'right' }];
  rule(page, 60, 460, 80);
  row(page, bold, columns, ['Requirement', 'Owner', 'Response'], 94);
  row(page, bold, columns, ['', '', 'days'], 106);
  rule(page, 60, 460, 112);
  const rows = [
    [['Respond to priority one', 'incidents'], ['Support desk'], ['1']],
    [['Publish the post-incident', 'review'], ['Engineering', 'leadership'], ['10']],
    [['Rotate access keys'], ['Security'], ['90']],
    [['Archive closed tickets'], ['Support desk'], ['365']],
  ];
  let y = 128;
  for (const cells of rows) {
    const height = Math.max(...cells.map((c) => c.length));
    for (let l = 0; l < height; l++) row(page, regular, columns, cells.map((c) => c[l] ?? ''), y + l * 12);
    y += (height - 1) * 12 + 8;
    rule(page, 60, 460, y);
    y += 16;
  }
  await savePdf('wrapped-cells.pdf', pdf);
}

function column(page: PDFPage, fonts: Fonts, side: string, x: number) {
  for (let i = 0; i < 30; i++) write(page, fonts.regular, `${side} line ${i} continues the story of the ${side} side`, x, 130 + i * 13, 9);
}

async function twoColumn() {
  const { pdf, ...fonts } = await newDoc();
  const page = addPage(pdf);
  write(page, fonts.bold, 'A study laid out in two columns with a title across both of them', 60, 80, 14);
  column(page, fonts, 'left', 50);
  column(page, fonts, 'right', 315);
  await savePdf('two-column.pdf', pdf);
}

/** Page 1 uses /Rotate; page 2 draws sideways on an unrotated page. */
async function rotated() {
  const { pdf, regular, bold } = await newDoc();
  for (const flagged of [true, false]) {
    const page = addPage(pdf);
    if (flagged) page.setRotation(degrees(90));
    const table = [['Vessel', 'Berth', 'Tonnage'], ['Aurora', '4', '12,500'], ['Borealis', '7', '8,200'], ['Cygnus', '2', '15,000']];
    table.forEach((cells, r) =>
      cells.forEach((text, c) => {
        const x = 80 + c * 150;
        const y = 595 - 100 - r * 20;
        // writeSideways takes display coordinates of a landscape page, y from its bottom.
        writeSideways(page, r === 0 ? bold : regular, text, x, A4.width - y);
      }),
    );
  }
  await savePdf('rotated.pdf', pdf);
}

function png(width: number, height: number): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // greyscale
  const pixels = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 1; x <= width; x++) pixels[y * (width + 1) + x] = (x ^ y) & 0xff;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function scans() {
  for (const [name, layout] of [['scanned.pdf', 'ii'], ['partly-scanned.pdf', 'tit']] as const) {
    const { pdf, regular } = await newDoc();
    const image = await pdf.embedPng(png(64, 64));
    for (const [i, kind] of [...layout].entries()) {
      const page = addPage(pdf);
      if (kind === 'i') page.drawImage(image, { x: 40, y: 40, width: 500, height: 700 });
      else write(page, regular, `This typed page ${i + 1} has a real text layer.`, 60, 100);
    }
    await savePdf(name, pdf);
  }
}

/**
 * A password-protected PDF (standard security handler). The password check values are arbitrary,
 * so no password opens it, which is all the test needs and avoids a dependency on qpdf.
 */
function encrypted(): string {
  const hex = (label: string) => createHash('sha256').update(label).digest('hex');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
    `<< /Filter /Standard /V 1 /R 2 /O <${hex('owner')}> /U <${hex('user')}> /P -4 >>`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 5\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  const id = hex('id').slice(0, 32);
  return `${body}trailer\n<< /Size 5 /Root 1 0 R /Encrypt 4 0 R /ID [<${id}> <${id}>] >>\nstartxref\n${xref}\n%%EOF\n`;
}

function docx(): Uint8Array {
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const para = (text: string, style = '') =>
    `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const tr = (cells: string[], header = false) =>
    `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.map((c) => `<w:tc>${c ? para(c) : '<w:p/>'}</w:tc>`).join('')}</w:tr>`;
  const body =
    para('Travel policy', 'Heading1') +
    para('Claims must be filed within 30 days.') +
    `<w:tbl>${tr(['Grade', 'Hotel', 'Meals'], true)}${tr(['Associate', '120', '40'])}${tr(['Director', '', '75'])}</w:tbl>` +
    para('Exceptions need written approval.');
  const R = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const O = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return makeZip({
    '[Content_Types].xml':
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="${R}"><Relationship Id="rId1" Type="${O}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="${R}"><Relationship Id="rId1" Type="${O}/styles" Target="styles.xml"/></Relationships>`,
    'word/styles.xml': `<?xml version="1.0"?><w:styles ${w}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`,
    'word/document.xml': `<?xml version="1.0"?><w:document ${w}><w:body>${body}</w:body></w:document>`,
  });
}

await mkdir(OUT, { recursive: true });
await Promise.all([priceTable(), multipageTable(), longReport(), financial(), wrappedCells(), twoColumn(), rotated(), scans()]);
await save('encrypted.pdf', encrypted());
await save('corrupt.pdf', `%PDF-1.7\n${'\u0001garbage that is not a pdf body '.repeat(40)}`);
await save('renamed-image.pdf', png(16, 16));
await save('empty.txt', '');
await save('travel-policy.docx', docx());
