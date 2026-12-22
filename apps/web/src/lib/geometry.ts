import type { Highlight } from '@app/shared';

/** Size of a page as displayed (rotation applied), in PDF points. */
export type PageSize = { width: number; height: number };
/** Percentages of the displayed page, so boxes stay put at any zoom or pixel ratio. */
export type Box = { left: number; top: number; width: number; height: number };

const clamp = (n: number, max: number) => Math.min(Math.max(n, 0), max);
const percent = (n: number, of: number) => Math.round((n / of) * 100_000) / 1000;

export function highlightBoxes(highlights: Highlight[], page: number, size: PageSize): Box[] {
  return highlights
    .filter((h) => h.page === page && h.bbox.every(Number.isFinite))
    .map(({ bbox: [ax, ay, bx, by] }) => {
      const x0 = clamp(Math.min(ax, bx), size.width);
      const x1 = clamp(Math.max(ax, bx), size.width);
      const y0 = clamp(Math.min(ay, by), size.height);
      const y1 = clamp(Math.max(ay, by), size.height);
      return {
        left: percent(x0, size.width),
        top: percent(y0, size.height),
        width: percent(x1 - x0, size.width),
        height: percent(y1 - y0, size.height),
      };
    })
    .filter((box) => box.width > 0 && box.height > 0);
}

/** Browsers silently blank canvases that are too large, notably on phones. */
const MAX_CANVAS_PIXELS = 16_000_000;

export function canvasSize(
  size: PageSize,
  scale: number,
  devicePixelRatio: number,
  maxPixels = MAX_CANVAS_PIXELS,
) {
  const cssWidth = size.width * scale;
  const cssHeight = size.height * scale;
  const pixelRatio = Math.min(devicePixelRatio, Math.sqrt(maxPixels / (cssWidth * cssHeight)));
  return { cssWidth, cssHeight, pixelRatio };
}

export function stepPage(page: number, delta: number, pageCount: number): number {
  const next = Math.trunc(page + delta);
  return Number.isFinite(next) ? Math.min(Math.max(next, 1), pageCount) : 1;
}

export const pageCountLabel = (page: number, pageCount: number) =>
  `Page ${page.toLocaleString('en')} of ${pageCount.toLocaleString('en')}`;
