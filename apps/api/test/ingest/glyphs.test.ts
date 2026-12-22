import { describe, expect, it } from 'vitest';
import { ingest } from '../../src/ingest/index';

/** A one-page PDF whose font maps the full stop to U+FFFD, as some government typesetting does. */
function brokenPeriod(lines: string[]): Uint8Array {
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def
1 begincodespacerange <00> <ff> endcodespacerange 1 beginbfchar <2e> <fffd> endbfchar endcmap end end`;
  const content = lines.map((l, i) => `BT /F1 10 Tf 60 ${750 - i * 14} Td (${l}) Tj ET`).join('\n');
  const stream = (s: string) => `<< /Length ${s.length} >>\nstream\n${s}\nendstream`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    stream(content),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>',
    stream(cmap),
  ];
  let body = '%PDF-1.5\n';
  const offsets = objects.map((o, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 7\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return new TextEncoder().encode(`${body}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

const content = async (lines: string[]) => (await ingest(brokenPeriod(lines), 'pdf')).chunks.map((c) => c.content).join('\n');

describe('unmapped glyphs', () => {
  it('reads the glyph as a full stop when it also draws leader dots, then drops the leaders', async () => {
    const text = await content(['1990 .................... 66.5', '1991 .................... 66.2']);
    expect(text).toContain('66.5');
    expect(text).toContain('1990');
    expect(text).not.toMatch(/\uFFFD|\.{4}/);
  });

  it('leaves it visibly unknown, never dropped, without that evidence', async () => {
    const text = await content(['The rate was 66.5 percent']);
    expect(text).toContain('66\uFFFD5');
    expect(text).not.toContain('665');
  });
});
