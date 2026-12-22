import type { Highlight } from '@app/shared';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';
import { canvasSize, highlightBoxes, type PageSize } from '@/lib/geometry';

type Props = {
  pdf: PDFDocumentProxy;
  page: number;
  /** CSS pixels available; zoom 1 fits the page to it. */
  width: number;
  zoom: number;
  highlights: Highlight[];
  label: string;
};

export function PdfPage({ pdf, page, width, zoom, highlights, label }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<(PageSize & { page: number }) | null>(null);

  useEffect(() => {
    let cancelled = false;
    let task: RenderTask | undefined;
    void (async () => {
      const source = await pdf.getPage(page);
      const element = canvas.current;
      if (cancelled || !element) return;
      // The viewport applies the page's own rotation: this is the page as a reader sees it.
      const natural = source.getViewport({ scale: 1 });
      const scale = (width / natural.width) * zoom;
      const { cssWidth, cssHeight, pixelRatio } = canvasSize(natural, scale, window.devicePixelRatio || 1);
      element.width = Math.floor(cssWidth * pixelRatio);
      element.height = Math.floor(cssHeight * pixelRatio);
      element.style.width = `${cssWidth}px`;
      element.style.height = `${cssHeight}px`;
      task = source.render({
        canvas: element,
        viewport: source.getViewport({ scale }),
        transform: [pixelRatio, 0, 0, pixelRatio, 0, 0],
      });
      setSize({ width: natural.width, height: natural.height, page });
      await task.promise.catch((error: Error) => {
        if (error.name !== 'RenderingCancelledException') throw error;
      });
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, page, width, zoom]);

  const boxes = size?.page === page ? highlightBoxes(highlights, page, size) : [];
  const first = boxes[0];
  useEffect(() => {
    overlay.current?.firstElementChild?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [first?.top, first?.left, page]);

  return (
    <div className="relative mx-auto w-fit bg-white shadow-md">
      <canvas ref={canvas} role="img" aria-label={label} className="block" />
      <div ref={overlay} aria-hidden="true" className="pointer-events-none absolute inset-0">
        {boxes.map((box, i) => (
          <div
            key={i}
            data-testid="highlight"
            className="absolute rounded-xs bg-(--mark) outline-1 outline-(--mark-line) mix-blend-multiply"
            style={{
              left: `${box.left}%`,
              top: `${box.top}%`,
              width: `${box.width}%`,
              height: `${box.height}%`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
