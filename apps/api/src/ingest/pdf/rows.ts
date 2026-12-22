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
  const flush = () => {
    if (dots.map((d) => d.text).join('').replaceAll(' ', '').length < 3) out.push(...dots);
    dots = [];
  };
  for (const item of items) {
    if (DOTS.test(item.text)) dots.push(item);
    else {
      flush();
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
  for (const raw of withoutLeaders([...items].sort((a, b) => a.x - b.x))) {
    const item = isExponent(previous, raw) ? { ...raw, text: `^${raw.text}` } : raw;
    previous = raw;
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

type Group = { y: number; size: number; items: Item[] };

/**
 * A raised "th" or footnote mark can sit too high to share its line's baseline. If every piece of a
 * small group touches text of the line just below it, it belongs inside that line.
 */
function joinRaised(groups: Group[]): Group[] {
  return groups.filter((g, i) => {
    // Another column's line may sit between the raised text and the line it belongs to.
    const line = groups.slice(i + 1, i + 4).find(
      (below) =>
        g.size < 0.8 * below.size &&
        below.y - g.y <= 0.6 * below.size &&
        g.items.every((a) => below.items.some((b) => Math.abs(a.x - b.x1) < 1.5 || Math.abs(b.x - a.x1) < 0.35 * below.size)),
    );
    line?.items.push(...g.items);
    return !line;
  });
}

/** Groups runs that share a baseline (superscripts included) into visual rows, top to bottom. */
export function buildRows(items: Item[], page: number): Row[] {
  const groups: Group[] = [];
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const group = groups.at(-1);
    // Two runs printed over each other's width on different baselines are two lines, however close.
    const stacked = group?.items.some(
      (o) => Math.min(o.x1, item.x1) - Math.max(o.x, item.x) > 2 && Math.abs(o.y - item.y) > 0.5 * Math.min(o.size, item.size),
    );
    if (group && !stacked && item.y - group.y <= 0.4 * Math.max(group.size, item.size)) {
      group.items.push(item);
      // The baseline of the largest text wins, so a footnote mark does not drag the row.
      if (item.size > group.size) Object.assign(group, { y: item.y, size: item.size });
    } else groups.push({ y: item.y, size: item.size, items: [item] });
  }
  const rows = joinRaised(groups).map((g) => ({ page, y: g.y, size: g.size, segments: segmentsOf(g.items) }));
  // A line of nothing but leader dots leaves no segments.
  return rows.filter((r) => r.segments.length > 0);
}
