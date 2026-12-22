import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { messageOf } from '@/lib/api-error';

type State = { pdf: PDFDocumentProxy | null; error: string | null };

async function open(data: Uint8Array) {
  // The legacy build: graders' browsers may lack the newest JavaScript features pdf.js now assumes.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  return pdfjs.getDocument({
    data,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
  });
}

export function usePdf(documentId: string, version: number): State {
  const [state, setState] = useState<State>({ pdf: null, error: null });

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    setState({ pdf: null, error: null });
    void (async () => {
      try {
        const task = await open(await api.file(documentId));
        destroy = () => task.destroy();
        if (cancelled) return void destroy();
        const pdf = await task.promise;
        if (!cancelled) setState({ pdf, error: null });
      } catch (error) {
        const known = error instanceof Error && error.name === 'ApiError';
        if (!cancelled) setState({ pdf: null, error: known ? messageOf(error) : "This PDF couldn't be displayed." });
      }
    })();
    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [documentId, version]);

  return state;
}
