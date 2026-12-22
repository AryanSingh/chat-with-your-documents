import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { getDocument, OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { sanitize } from '../sanitize';
import { UnreadableFile, type Bbox } from '../types';
import type { Item, Rule, Wall } from './geometry';
import { UnknownGlyphs } from './glyphs';

export const MAX_PAGES = 1000;

const assets = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const LEADERS = /(?:\s?[.·]){4,}|…{2,}/g;

export type PageItems = { number: number; width: number; height: number; items: Item[]; sideways: Item[]; rules: Rule[]; walls: Wall[] };

type Turn = 0 | 90 | 180 | 270;
type Glyphs = { text: string; x: number; y: number; width: number; size: number; turn: Turn; bold: boolean; trails: boolean };

/** Maps a point so that text running in direction `turn` reads left to right. */
function upright(x: number, y: number, turn: Turn, width: number, height: number): [number, number] {
  if (turn === 90) return [y, width - x];
  if (turn === 270) return [height - y, x];
  if (turn === 180) return [width - x, height - y];
  return [x, y];
}

function boxOf(g: Glyphs): Bbox {
  const a = (g.turn * Math.PI) / 180;
  const along = [Math.cos(a), Math.sin(a)] as const;
  const down = [-Math.sin(a), Math.cos(a)] as const;
  const corners = [0, g.width].flatMap((w) =>
    [-0.8 * g.size, 0.2 * g.size].map((h) => [g.x + along[0] * w + down[0] * h, g.y + along[1] * w + down[1] * h]),
  );
  const xs = corners.map((c) => c[0]!);
  const ys = corners.map((c) => c[1]!);
  const round = (n: number) => Math.round(n * 100) / 100;
  return [round(Math.min(...xs)), round(Math.min(...ys)), round(Math.max(...xs)), round(Math.max(...ys))];
}

/** Lays out one page's glyph runs in the direction most of its text is written. */
function orient(number: number, glyphs: Glyphs[], paths: number[][], width: number, height: number): PageItems {
  const chars = new Map<Turn, number>();
  for (const g of glyphs) chars.set(g.turn, (chars.get(g.turn) ?? 0) + g.text.length);
  const main = [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const turned = main === 90 || main === 270;
  const items: Item[] = [];
  const sideways: Item[] = [];
  for (const g of glyphs) {
    const [x, y] = upright(g.x, g.y, main, width, height);
    const item: Item = { text: g.text, x, x1: x + g.width, y, size: g.size, bold: g.bold, box: boxOf(g), ...(g.trails ? { trails: true } : {}) };
    (g.turn === main ? items : sideways).push(item);
  }
  const rules = paths.flatMap(([x0, y0, x1, y1]) => {
    const [ax, ay] = upright(x0!, y0!, main, width, height);
    const [bx, by] = upright(x1!, y1!, main, width, height);
    const thin = Math.abs(ay - by) < 2 && Math.abs(ax - bx) > 10;
    return thin ? [{ y: (ay + by) / 2, x: Math.min(ax, bx), x1: Math.max(ax, bx) }] : [];
  });
  const walls = paths.flatMap(([x0, y0, x1, y1]) => {
    const [ax, ay] = upright(x0!, y0!, main, width, height);
    const [bx, by] = upright(x1!, y1!, main, width, height);
    const thin = Math.abs(ax - bx) < 2 && Math.abs(ay - by) > 4;
    return thin ? [{ x: (ax + bx) / 2, y: Math.min(ay, by), y1: Math.max(ay, by) }] : [];
  });
  return { number, width: turned ? height : width, height: turned ? width : height, items, sideways, rules, walls };
}

type PdfPage = Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>['promise']>['getPage']>>;

/** Bounding boxes, in viewport coordinates, of the paths a page draws. Only the thin ones matter later. */
async function drawnPaths(page: PdfPage, view: number[], unknown: UnknownGlyphs): Promise<number[][]> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const stack: number[][] = [];
  let ctm = view;
  const out: number[][] = [];
  for (const [i, fn] of fnArray.entries()) {
    const args = argsArray[i] as unknown[];
    if (fn === OPS.setFont) unknown.setFont(args[0] as string);
    else if (fn === OPS.showText) unknown.show(args[0] as unknown[]);
    else if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = Util.transform(ctm, args) as number[];
    else if (fn === OPS.constructPath && args[2]) {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = args[2] as ArrayLike<number> as number[];
      const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = ctm;
      out.push([a * x0 + c * y0 + e, b * x0 + d * y0 + f, a * x1 + c * y1 + e, b * x1 + d * y1 + f]);
    }
  }
  return out;
}

async function readPage(page: PdfPage, number: number): Promise<PageItems> {
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  // Reading the operator list also loads the fonts, whose real names tell us what is bold.
  const unknown = new UnknownGlyphs();
  const paths = items.length ? await drawnPaths(page, viewport.transform, unknown) : [];
  const repaired = unknown.recover((id) => (page.commonObjs.has(id) ? (page.commonObjs.get(id) as object) : undefined));
  const bold = new Map<string, boolean>();
  const isBold = (font: string) => {
    let known = bold.get(font);
    if (known === undefined) {
      const name = page.commonObjs.has(font) ? (page.commonObjs.get(font) as { name?: string }).name : undefined;
      bold.set(font, (known = /bold|black|heavy/i.test(name ?? '')));
    }
    return known;
  };
  const glyphs = items.flatMap((item): Glyphs[] => {
    if (!('str' in item)) return [];
    const repair = repaired.get(item.fontName);
    const str = repair ? item.str.replaceAll('\uFFFD', repair) : item.str;
    const raw = sanitize(str).replace(/\s+/g, ' ');
    // A run of nothing but dots is judged with its neighbours, when rows are built.
    const stripped = /^[.·… ]+$/.test(raw) ? raw : raw.replace(LEADERS, ' ');
    const text = stripped.trim();
    if (!text) return [];
    const m = Util.transform(viewport.transform, item.transform) as number[];
    const [a = 1, b = 0, c = 0, d = 1, x = 0, y = 0] = m;
    const size = Math.hypot(c, d);
    const turn = ((Math.round(Math.atan2(b, a) / (Math.PI / 2)) * 90 + 360) % 360) as Turn;
    // Width shrinks with the trimmed characters, assuming they are of average width.
    const width = item.width * (stripped === raw ? 1 : text.length / raw.length);
    return [{ text, x, y, width, size, turn, bold: isBold(item.fontName), trails: stripped === raw && /\s$/.test(raw) }];
  });
  return orient(number, glyphs, paths, viewport.width, viewport.height);
}

export async function readPdf(bytes: Uint8Array): Promise<PageItems[]> {
  const task = getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    standardFontDataUrl: join(assets, 'standard_fonts/'),
    cMapUrl: join(assets, 'cmaps/'),
    cMapPacked: true,
    verbosity: 0,
    // Needed to see glyph names when a character has no Unicode mapping.
    fontExtraProperties: true,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) {
      throw new UnreadableFile(`This PDF has ${pdf.numPages.toLocaleString('en-US')} pages. The limit is 1,000.`);
    }
    const pages: PageItems[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      pages.push(await readPage(page, number));
      page.cleanup();
    }
    return pages;
  } catch (error) {
    if (error instanceof UnreadableFile) throw error;
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new UnreadableFile('This PDF is protected by a password. Remove the password and upload it again.');
    }
    throw new UnreadableFile('We could not read this PDF. The file may be damaged.');
  } finally {
    await task.destroy();
  }
}
