// A tiny uncompressed PDF writer, so tests know exactly where every line is on the page.
export type PdfPageSpec = { lines: string[]; rotate?: 0 | 90 };

const WIDTH = 612;
const HEIGHT = 792;
const SIZE = 14;
const LEADING = 28;
const LEFT = 72;
const TOP_BASELINE = 700;

export function makePdf(pages: PdfPageSpec[]): Buffer {
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'];
  const kids: string[] = [];
  for (const page of pages) {
    const stream = page.lines
      .map((text, i) => `BT /F1 ${SIZE} Tf 1 0 0 1 ${LEFT} ${TOP_BASELINE - i * LEADING} Tm (${text.replace(/[\\()]/g, '\\$&')}) Tj ET`)
      .join('\n');
    const id = objects.length + 1;
    kids.push(`${id} 0 R`);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Rotate ${page.rotate ?? 0} /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;

  let body = '%PDF-1.7\n';
  const offsets = objects.map((object, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

export type PdfLine = { page: number; text: string; bbox: [number, number, number, number] };

/** Line boxes in the displayed page's frame (top-left origin), for PDFs made by makePdf. */
export function readPdfLines(bytes: Buffer): { pageCount: number; lines: PdfLine[] } {
  const source = bytes.toString('latin1');
  const pages = [...source.matchAll(/\/Rotate (\d+)[\s\S]*?stream\n([\s\S]*?)\nendstream/g)];
  const lines = pages.flatMap(([, rotate, stream], index) =>
    [...(stream ?? '').matchAll(/1 0 0 1 (\d+) (\d+) Tm \((.*)\) Tj/g)].map(([, x, y, escaped]): PdfLine => {
      const text = (escaped ?? '').replace(/\\(.)/g, '$1');
      const left = Number(x);
      const baseline = Number(y);
      const right = left + text.length * SIZE * 0.6;
      const bbox: PdfLine['bbox'] =
        rotate === '90'
          ? [baseline - 4, left, baseline + 12, right]
          : [left, HEIGHT - baseline - 12, right, HEIGHT - baseline + 4];
      return { page: index + 1, text, bbox };
    }),
  );
  return { pageCount: pages.length, lines };
}
