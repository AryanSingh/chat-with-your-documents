import { rowText, type Row, type Rule, type Wall } from './geometry';

export type Page = { number: number; width: number; height: number; rows: Row[]; rules: Rule[]; walls: Wall[] };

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

type Seen = { row: Row; page: number; key: string; value: number };

/** Each place in a line where a page number could stand, with the line's text around it. */
function numbered(row: Row, page: number): Seen[] {
  const text = rowText(row);
  const at = ` @${Math.round(row.y / 4)}`;
  return [/(\bpage )(\d+)/i, /^()(\d+)\b/, /\b()(\d+)$/].flatMap((pattern, n) => {
    const match = pattern.exec(text);
    if (!match) return [];
    const start = match.index + match[1]!.length;
    const key = `${n}:${text.slice(0, start)}#${text.slice(start + match[2]!.length)}${at}`;
    return [{ row, page, key, value: Number(match[2]) }];
  });
}

/**
 * Removes headers and footers that repeat on at least half of the pages: the same words, or words
 * whose one changing number counts up with the pages. Any other changing number may be data.
 * One copy of repeated words is kept.
 */
export function dropRunningRows(pages: Page[]): void {
  if (pages.length < 2) return;
  const needed = Math.max(2, Math.ceil(pages.length / 2));
  const margins = pages.flatMap((page, index) => marginRows(page).map((row) => ({ row, index })));
  const groups = new Map<string, Seen[]>();
  for (const { row, index } of margins) {
    const exact = { row, page: index, key: `=${rowText(row)} @${Math.round(row.y / 4)}`, value: index };
    for (const seen of [exact, ...numbered(row, index)]) {
      const group = groups.get(seen.key);
      if (group) group.push(seen);
      else groups.set(seen.key, [seen]);
    }
  }
  const repeated = new Set<Row>();
  for (const group of groups.values()) {
    const offsets = new Set(group.map((s) => `${s.page}:${s.value - s.page}`));
    // A page number has a neighbour one page away that is one higher or lower.
    const counting = group.filter((s) => [-1, 1].some((d) => offsets.has(`${s.page + d}:${s.value - s.page}`)));
    const sameWords = group[0]!.key.startsWith('=');
    const found = sameWords ? group : counting;
    if (new Set(found.map((s) => s.page)).size < needed) continue;
    // Repeated words may still be a fact ("Total due: 410"), so one copy stays: the first header or
    // the last footer, where it cannot come between the two halves of a table.
    const atTop = group[0]!.row.y < pages[group[0]!.page]!.height / 2;
    const kept = sameWords ? found.at(atTop ? 0 : -1) : undefined;
    for (const s of found) if (s !== kept) repeated.add(s.row);
  }
  for (const page of pages) page.rows = page.rows.filter((r) => !repeated.has(r));
}
