import { degrees, PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';

export const A4 = { width: 595, height: 842 };
const EPOCH = new Date('2024-01-01T00:00:00Z');

export type Fonts = { regular: PDFFont; bold: PDFFont };

export async function newDoc(): Promise<{ pdf: PDFDocument } & Fonts> {
  const pdf = await PDFDocument.create();
  pdf.setCreationDate(EPOCH);
  pdf.setModificationDate(EPOCH);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  return { pdf, regular, bold };
}

/** Draws with `y` measured from the top of the page, which is easier to reason about. */
export function write(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size = 10): void {
  if (text) page.drawText(text, { x, y: page.getHeight() - y, size, font });
}

/** `x` is the left edge, or the right edge when the column is right-aligned. */
export type Column = { x: number; align?: 'right' };

export function row(page: PDFPage, font: PDFFont, columns: Column[], cells: string[], y: number, size = 10): void {
  for (const [i, column] of columns.entries()) {
    const text = cells[i] ?? '';
    const x = column.align === 'right' ? column.x - font.widthOfTextAtSize(text, size) : column.x;
    write(page, font, text, x, y, size);
  }
}

export function rule(page: PDFPage, x0: number, x1: number, y: number): void {
  const at = page.getHeight() - y;
  page.drawLine({ start: { x: x0, y: at }, end: { x: x1, y: at }, thickness: 0.5 });
}

/** Text that reads upright once the page is shown turned 90 degrees clockwise. */
export function writeSideways(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size = 10): void {
  page.drawText(text, { x: y, y: x, size, font, rotate: degrees(90) });
}
