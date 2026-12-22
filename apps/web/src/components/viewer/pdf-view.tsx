import type { Citation } from '@app/shared';
import { useEffect, useRef, useState } from 'react';
import { pageCountLabel, stepPage } from '@/lib/geometry';
import { PdfPage } from './pdf-page';
import { usePdf } from './use-pdf';

const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 3];

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

export function PdfView({ citation }: { citation: Citation }) {
  const { pdf, error } = usePdf(citation.documentId, citation.version);
  const [page, setPage] = useState(citation.page ?? 1);
  const [zoomStep, setZoomStep] = useState(1);
  const { ref, width } = useWidth();
  useEffect(() => setPage(citation.page ?? 1), [citation]);

  const zoom = ZOOMS[zoomStep] ?? 1;
  const count = pdf?.numPages ?? 1;
  const shown = stepPage(page, 0, count);
  const go = (delta: number) => setPage(stepPage(shown, delta, count));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="toolbar" aria-label="Page controls" className="flex flex-wrap items-center gap-1 whitespace-nowrap border-b border-line px-3 py-1.5">
        <button className="btn px-2.5" aria-label="Previous page" onClick={() => go(-1)} aria-disabled={!pdf || shown <= 1}>
          Prev
        </button>
        <p aria-live="polite" className="px-1 text-sm tabular-nums">
          {pdf ? pageCountLabel(shown, count) : 'Loading…'}
        </p>
        <button className="btn px-2.5" aria-label="Next page" onClick={() => go(1)} aria-disabled={!pdf || shown >= count}>
          Next
        </button>
        <span className="flex-1" />
        <button
          className="btn px-2.5"
          aria-label="Zoom out"
          aria-disabled={zoomStep === 0}
          onClick={() => setZoomStep(Math.max(zoomStep - 1, 0))}
        >
          −
        </button>
        <span className="w-11 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
        <button
          className="btn px-2.5"
          aria-label="Zoom in"
          aria-disabled={zoomStep === ZOOMS.length - 1}
          onClick={() => setZoomStep(Math.min(zoomStep + 1, ZOOMS.length - 1))}
        >
          +
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-paper p-3" tabIndex={0} aria-label="Document page">
        <div ref={ref}>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          {pdf && width > 0 && (
            <PdfPage
              pdf={pdf}
              page={shown}
              width={width}
              zoom={zoom}
              highlights={citation.highlights}
              label={`Page ${shown} of ${citation.documentName}`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
