import { isValue, isYear, union, type Item, type Row, type Segment } from './geometry';

const CURRENCY = /^[$€£¥₹]$/;
const SUFFIX = /^(?:%|\))$/;

/** Gap (in ems) beyond which two runs belong to different cells. Numbers are packed tighter than words. */
const isCell = (text: string) => isValue(text) || isYear(text);
const segmentGap = (a: string, b: string) => (isCell(a) && isCell(b) ? 0.45 : 0.9);

const DOTS = /^[.·… ]+$/;

/** Dot leaders are decoration, however they were drawn: a stretch of dot-only runs adding up to three or more. */
function withoutLeaders(items: Item[]): Item[] {
  const out: Item[] = [];
  let dots: Item[] = [];
  const flush = (next?: Item) => {
    // ".953": a lone point set tight against a figure and apart from the dots before it is its decimal point.
    const point = dots.at(-1);
    const before = dots.at(-2);
    const decimal =
      point?.text === '.' &&
      next !== undefined &&
      /^\d/.test(next.text) &&
      next.x - point.x1 < 0.12 * point.size &&
      (!before || point.x - before.x1 > 0.3 * point.size);
    if (decimal) dots.pop();
    if (dots.map((d) => d.text).join('').replaceAll(' ', '').length < 3) out.push(...dots);
    if (decimal) out.push(point);
    dots = [];
  };
  for (const item of items) {
    if (DOTS.test(item.text)) dots.push(item);
    else {
      flush(item);
      out.push(item);
    }
  }
  flush();
  return out;
}

/** Small raised digits right after digits: without a mark, ten to the 20th would read as 1020. */
const isExponent = (before: Item | undefined, item: Item) =>
  before !== undefined &&
  /\d$/.test(before.text) &&
  /^[-−]?\d{1,3}$/.test(item.text) &&
  item.size < 0.85 * before.size &&
  before.y - item.y > 0.2 * before.size &&
  item.x - before.x1 < 0.15 * before.size;

function segmentsOf(items: Item[]): Segment[] {
  const out: Segment[] = [];
  let previous: Item | undefined;
  /** A run that ends in a space is a separate word from what follows, however close. */
  const spacing = (gap: number, size: number) => (gap > 0.15 * size || previous?.trails ? ' ' : '');
  for (const raw of withoutLeaders([...items].sort((a, b) => a.x - b.x))) {
    const item = isExponent(previous, raw) ? { ...raw, text: `^${raw.text}` } : raw;
    const last = out.at(-1);
    const gap = last ? item.x - last.x1 : Infinity;
    const space = spacing(gap, item.size);
    previous = raw;
    if (last && gap <= segmentGap(last.text, item.text) * Math.max(last.size, item.size)) {
      // Fake bold draws the same glyphs twice, slightly offset.
      if (item.text === last.text && gap < -0.8 * (item.x1 - item.x)) continue;
      last.text += space + item.text;
      last.x1 = Math.max(last.x1, item.x1);
      last.bold &&= item.bold;
      last.box = union(last.box, item.box);
      // Remembered in case the columns below show this was two cells after all.
      if (gap > 0.45 * item.size) last.parts!.push({ text: item.text, x: item.x, x1: item.x1, size: item.size, bold: item.bold, box: item.box });
      else {
        const part = last.parts!.at(-1)!;
        Object.assign(part, { text: part.text + space + item.text, x1: item.x1, box: union(part.box, item.box) });
      }
    } else {
      const segment = { text: item.text, x: item.x, x1: item.x1, size: item.size, bold: item.bold, box: item.box };
      out.push({ ...segment, parts: [{ ...segment }] });
    }
  }
  return attachMarker(attachSymbols(out.flatMap(splitYears)));
}

const MARKER = /^(?:[•◦▪‣]|\(?[a-z0-9]{1,2}[.)]|\d+(?:\.\d+)+\.?)$/i;

/** A bullet or section number set apart from its text is part of that line, not a cell. */
function attachMarker(segments: Segment[]): Segment[] {
  const [first, second, ...rest] = segments;
  if (!first || !second || !MARKER.test(first.text) || isValue(second.text) || second.text.split(' ').length < 3) return segments;
  return [{ ...second, text: `${first.text} ${second.text}`, x: first.x, box: union(first.box, second.box), parts: undefined }, ...rest];
}

/**
 * The PDF reader itself joins neighbouring year titles into one string ("2024 2025 2026").
 * Years are all the same width, so their positions can be recovered by dividing it evenly.
 */
function splitYears(s: Segment): Segment[] {
  const years = s.text.split(' ');
  if (years.length < 2 || !years.every(isYear)) return [s];
  const step = (s.x1 - s.x) / years.length;
  return years.map((text, i) => {
    const x = s.x + i * step;
    const box: Segment['box'] = [s.box[0] + i * step, s.box[1], s.box[0] + (i + 1) * step, s.box[3]];
    return { ...s, text, x, x1: x + step * 0.85, box, parts: undefined };
  });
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

/**
 * The baseline of the line each item belongs to. A raised "th" or footnote mark sits above its own
 * baseline, sometimes nearer to another column's line; it belongs with the larger text it touches.
 */
function baselines(items: Item[]): (item: Item) => number {
  const raised = new Map<Item, number>();
  const byY = [...items].sort((a, b) => a.y - b.y);
  byY.forEach((item, i) => {
    for (let j = i + 1; j < byY.length; j++) {
      const other = byY[j]!;
      if (other.y - item.y > 0.6 * other.size) {
        if (other.y - item.y > 40) break;
        continue;
      }
      if (other.y > item.y && item.size < 0.8 * other.size && item.x - other.x1 > -1.5 && item.x - other.x1 < 1.5) {
        raised.set(item, other.y);
        break;
      }
    }
  });
  return (item) => raised.get(item) ?? item.y;
}

/** Groups runs that share a baseline (superscripts included) into visual rows, top to bottom. */
export function buildRows(items: Item[], page: number): Row[] {
  const base = baselines(items);
  const groups: { y: number; size: number; items: Item[] }[] = [];
  for (const item of [...items].sort((a, b) => base(a) - base(b) || a.x - b.x)) {
    const group = groups.at(-1);
    // Two runs printed over each other's width on different baselines are two lines, however close.
    const stacked = group?.items.some(
      (o) => Math.min(o.x1, item.x1) - Math.max(o.x, item.x) > 2 && Math.abs(base(o) - base(item)) > 0.5 * Math.min(o.size, item.size),
    );
    if (group && !stacked && base(item) - group.y <= 0.4 * Math.max(group.size, item.size)) {
      group.items.push(item);
      // The baseline of the largest text wins, so a footnote mark does not drag the row.
      if (item.size > group.size) Object.assign(group, { y: base(item), size: item.size });
    } else groups.push({ y: base(item), size: item.size, items: [item] });
  }
  const rows = groups.map((g) => ({ page, y: g.y, size: g.size, segments: segmentsOf(g.items) }));
  // A line of nothing but leader dots leaves no segments.
  return rows.filter((r) => r.segments.length > 0);
}
