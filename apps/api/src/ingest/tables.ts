export const markdownCells = (row: string): string[] =>
  row
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, '|').trim());

/** `Header: value | Header: value`; empty cells are left out because each value carries its name. */
export const tableRow = (cells: string[], header: string[]): string =>
  cells.flatMap((c, i) => (c ? [header[i] ? `${header[i]}: ${c}` : c] : [])).join(' | ');
