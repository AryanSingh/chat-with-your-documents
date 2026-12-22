import { describe, expect, it } from 'vitest';
import { canvasSize, highlightBoxes, pageCountLabel, stepPage } from '@/lib/geometry';

const letter = { width: 612, height: 792 };

describe('highlightBoxes', () => {
  it('turns PDF points (top-left origin) into percentages of the page, so any zoom lines up', () => {
    const [box] = highlightBoxes([{ page: 2, bbox: [61.2, 79.2, 306, 99] }], 2, letter);
    expect(box).toEqual({ left: 10, top: 10, width: 40, height: 2.5 });
  });

  it('keeps only the boxes on the page being shown', () => {
    const highlights = [
      { page: 1, bbox: [0, 0, 10, 10] as [number, number, number, number] },
      { page: 2, bbox: [0, 0, 20, 10] as [number, number, number, number] },
    ];
    expect(highlightBoxes(highlights, 2, letter)).toHaveLength(1);
    expect(highlightBoxes(highlights, 3, letter)).toEqual([]);
  });

  it('measures against the page as displayed, so a rotated page uses its swapped size', () => {
    const landscape = { width: 792, height: 612 };
    const [box] = highlightBoxes([{ page: 1, bbox: [396, 306, 792, 612] }], 1, landscape);
    expect(box).toEqual({ left: 50, top: 50, width: 50, height: 50 });
  });

  it('clamps boxes that spill off the page and drops empty or broken ones', () => {
    const [box, ...rest] = highlightBoxes(
      [
        { page: 1, bbox: [-20, -5, 700, 396] },
        { page: 1, bbox: [50, 50, 50, 60] },
        { page: 1, bbox: [NaN, 0, 10, 10] },
        { page: 1, bbox: [700, 10, 800, 20] },
      ],
      1,
      letter,
    );
    expect(box).toEqual({ left: 0, top: 0, width: 100, height: 50 });
    expect(rest).toEqual([]);
  });

  it('accepts corners given in either order', () => {
    const [box] = highlightBoxes([{ page: 1, bbox: [306, 396, 0, 0] }], 1, letter);
    expect(box).toEqual({ left: 0, top: 0, width: 50, height: 50 });
  });
});

describe('canvasSize', () => {
  it('draws at device resolution but lays out at CSS size', () => {
    expect(canvasSize(letter, 1, 2)).toEqual({ cssWidth: 612, cssHeight: 792, pixelRatio: 2 });
  });

  it('lowers the resolution rather than allocating a huge canvas', () => {
    const { cssWidth, cssHeight, pixelRatio } = canvasSize(letter, 4, 3, 8_000_000);
    expect(cssWidth).toBe(2448);
    expect(cssWidth * pixelRatio * cssHeight * pixelRatio).toBeLessThanOrEqual(8_000_001);
  });
});

describe('page navigation', () => {
  it('stays inside the document', () => {
    expect(stepPage(1, -1, 10)).toBe(1);
    expect(stepPage(10, 1, 10)).toBe(10);
    expect(stepPage(4, 1, 10)).toBe(5);
    expect(stepPage(999, 0, 10)).toBe(10);
    expect(stepPage(Number.NaN, 0, 10)).toBe(1);
  });

  it('labels the position', () => {
    expect(pageCountLabel(3, 1000)).toBe('Page 3 of 1,000');
  });
});
