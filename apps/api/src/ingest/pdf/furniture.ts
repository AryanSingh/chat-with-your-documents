import { rowText, type Row, type Rule, type Wall } from './geometry';

export type Page = { number: number; width: number; height: number; rows: Row[]; rules: Rule[]; walls: Wall[] };

/** Page numbers differ between pages; other digits may be data, so only these are ignored. */
const key = (row: Row) =>
  rowText(row)
    .replace(/\bpage \d+(?: of \d+)?/i, 'page #')
    .replace(/^\d+\b|\b\d+$/g, '#')
    .concat(` @${Math.round(row.y / 4)}`);

/** Rows in the top or bottom margin, set apart from the body. */
function marginRows(page: Page): Row[] {
  return page.rows.filter((row, i) => {
    const inMargin = (i < 2 && row.y < 0.1 * page.height) || (i >= page.rows.length - 2 && row.y > 0.9 * page.height);
    if (!inMargin || row.segments.length > 3) return false;
    if (row.segments.length === 1) return true;
    // Several cells close to the body are more likely a reprinted table header.
    const neighbour = page.rows[row.y < page.height / 2 ? i + 1 : i - 1];
    return !neighbour || Math.abs(neighbour.y - row.y) > 2.5 * row.size;
  });
}

/** Removes headers and footers that repeat on at least half of the pages. */
export function dropRunningRows(pages: Page[]): void {
  if (pages.length < 2) return;
  const seen = new Map<string, number>();
  for (const page of pages) for (const k of new Set(marginRows(page).map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
  const needed = Math.max(2, Math.ceil(pages.length / 2));
  for (const page of pages) {
    const repeated = new Set(marginRows(page).filter((r) => (seen.get(key(r)) ?? 0) >= needed));
    page.rows = page.rows.filter((r) => !repeated.has(r));
  }
}
