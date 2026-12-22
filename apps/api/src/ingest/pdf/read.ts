import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { sanitize } from '../sanitize';
import { UnreadableFile, type Bbox } from '../types';
import type { Item } from './geometry';

export const MAX_PAGES = 1000;

const assets = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const LEADERS = /(?:\s?[.·]){4,}|…{2,}/g;

export type PageItems = { number: number; width: number; height: number; items: Item[]; sideways: Item[] };

type Turn = 0 | 90 | 180 | 270;
type Glyphs = { text: string; x: number; y: number; width: number; size: number; turn: Turn; bold: boolean };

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
function orient(number: number, glyphs: Glyphs[], width: number, height: number): PageItems {
  const chars = new Map<Turn, number>();
  for (const g of glyphs) chars.set(g.turn, (chars.get(g.turn) ?? 0) + g.text.length);
  const main = [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const turned = main === 90 || main === 270;
  const items: Item[] = [];
  const sideways: Item[] = [];
  for (const g of glyphs) {
    const [x, y] = upright(g.x, g.y, main, width, height);
    const item: Item = { text: g.text, x, x1: x + g.width, y, size: g.size, bold: g.bold, box: boxOf(g) };
    (g.turn === main ? items : sideways).push(item);
  }
  return { number, width: turned ? height : width, height: turned ? width : height, items, sideways };
}

type PdfPage = Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>['promise']>['getPage']>>;

async function readPage(page: PdfPage, number: number): Promise<PageItems> {
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  // Loading the operator list is the only way to get real font names, which tell us what is bold.
  if (items.length) await page.getOperatorList();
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
    const raw = sanitize(item.str).replace(/\s+/g, ' ');
    const stripped = raw.replace(LEADERS, ' ');
    const text = stripped.trim();
    if (!text) return [];
    const m = Util.transform(viewport.transform, item.transform) as number[];
    const [a = 1, b = 0, c = 0, d = 1, x = 0, y = 0] = m;
    const size = Math.hypot(c, d);
    const turn = ((Math.round(Math.atan2(b, a) / (Math.PI / 2)) * 90 + 360) % 360) as Turn;
    // Width shrinks with the trimmed characters, assuming they are of average width.
    const width = item.width * (stripped === raw ? 1 : text.length / raw.length);
    return [{ text, x, y, width, size, turn, bold: isBold(item.fontName) }];
  });
  return orient(number, glyphs, viewport.width, viewport.height);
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
