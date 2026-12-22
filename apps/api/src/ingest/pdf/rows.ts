import { isValue, union, type Item, type Row, type Segment } from './geometry';

const CURRENCY = /^[$€£¥₹]$/;
const SUFFIX = /^(?:%|\))$/;

/** Gap (in ems) beyond which two runs belong to different cells. Numbers are packed tighter than words. */
const segmentGap = (a: string, b: string) => (isValue(a) && isValue(b) ? 0.45 : 0.9);

function segmentsOf(items: Item[]): Segment[] {
  const out: Segment[] = [];
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    const last = out.at(-1);
    const gap = last ? item.x - last.x1 : Infinity;
    if (last && gap <= segmentGap(last.text, item.text) * Math.max(last.size, item.size)) {
      // Fake bold draws the same glyphs twice, slightly offset.
      if (item.text === last.text && gap < -0.8 * (item.x1 - item.x)) continue;
      last.text += (gap > 0.15 * item.size ? ' ' : '') + item.text;
      last.x1 = Math.max(last.x1, item.x1);
      last.bold &&= item.bold;
      last.box = union(last.box, item.box);
      // Remembered in case the columns below show this was two cells after all.
      if (gap > 0.45 * item.size) last.parts!.push({ text: item.text, x: item.x, x1: item.x1, size: item.size, bold: item.bold, box: item.box });
      else {
        const part = last.parts!.at(-1)!;
        Object.assign(part, { text: part.text + (gap > 0.15 * item.size ? ' ' : '') + item.text, x1: item.x1, box: union(part.box, item.box) });
      }
    } else {
      const segment = { text: item.text, x: item.x, x1: item.x1, size: item.size, bold: item.bold, box: item.box };
      out.push({ ...segment, parts: [{ ...segment }] });
    }
  }
  return attachSymbols(out);
}

/** Statements print "$" and "%" far from the number. The number keeps its own x so columns stay narrow. */
function attachSymbols(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  let currency: Segment | undefined;
  for (const s of segments) {
    if (CURRENCY.test(s.text)) {
      if (currency) out.push(currency);
      currency = s;
      continue;
    }
    const last = out.at(-1);
    if (currency) {
      out.push({ ...s, text: `${currency.text} ${s.text}`, box: union(currency.box, s.box) });
      currency = undefined;
    } else if (SUFFIX.test(s.text) && last && isValue(last.text) && s.x - last.x1 < 3 * s.size) {
      last.text += s.text;
      last.box = union(last.box, s.box);
    } else out.push(s);
  }
  if (currency) out.push(currency);
  return out;
}

/** Groups runs that share a baseline (superscripts included) into visual rows, top to bottom. */
export function buildRows(items: Item[], page: number): Row[] {
  const groups: { y: number; size: number; items: Item[] }[] = [];
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const group = groups.at(-1);
    if (group && item.y - group.y <= 0.4 * Math.max(group.size, item.size)) {
      group.items.push(item);
      // The baseline of the largest text wins, so a footnote mark does not drag the row.
      if (item.size > group.size) Object.assign(group, { y: item.y, size: item.size });
    } else groups.push({ y: item.y, size: item.size, items: [item] });
  }
  return groups.map((g) => ({ page, y: g.y, size: g.size, segments: segmentsOf(g.items) }));
}
