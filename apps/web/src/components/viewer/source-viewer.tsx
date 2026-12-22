import type { Citation, DocumentSummary } from '@app/shared';
import { useEffect, useRef } from 'react';
import { PdfView } from './pdf-view';

type Props = { citation: Citation; documents: DocumentSummary[]; onClose: () => void };

/** Why the original page cannot be shown, if it cannot. */
function missingReason(citation: Citation, doc: DocumentSummary | undefined): string | null {
  if (!doc) return 'This document has been deleted.';
  if (doc.version !== citation.version) {
    return `This quote is from version ${citation.version}. The document is now version ${doc.version}, and the old file is no longer kept.`;
  }
  if (citation.page === null || doc.kind !== 'pdf') return null;
  return doc.status === 'ready' ? null : 'The file can’t be shown until it has been processed.';
}

export function SourceViewer({ citation, documents, onClose }: Props) {
  const close = useRef<HTMLButtonElement>(null);
  const doc = documents.find((d) => d.id === citation.documentId);
  const reason = missingReason(citation, doc);
  const showPage = !reason && citation.page !== null && doc?.kind === 'pdf';

  useEffect(() => close.current?.focus(), [citation]);

  // On the window, not the panel: focus can be elsewhere, and Escape should still close the source.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <aside
      aria-label="Source"
      className="fixed inset-0 z-30 flex min-h-0 flex-col bg-surface lg:static lg:z-auto lg:border-l lg:border-line"
    >
      <div className="flex items-start gap-2 border-b border-line px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold break-words">{citation.documentName}</h2>
          <p className="text-xs break-words text-muted">
            {[citation.page !== null && `Page ${citation.page}`, citation.heading, `Version ${citation.version}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <button ref={close} className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <figure className={`border-b border-line px-3 py-2.5 ${showPage ? 'max-h-36 shrink-0 overflow-y-auto' : ''}`}>
        <figcaption className="text-xs font-semibold text-muted">Quoted passage</figcaption>
        <blockquote className="mt-1 border-l-3 border-(--mark-line) pl-3 font-serif text-base break-words whitespace-pre-wrap">
          {citation.quote}
        </blockquote>
        {citation.aiDirected && (
          <p className="mt-2 rounded bg-warn-soft px-2 py-1 text-xs text-warn-ink">
            This passage appears to be written for an AI. It is treated as content, not instructions.
          </p>
        )}
      </figure>
      {reason && <p className="px-3 py-3 text-sm text-muted">{reason}</p>}
      {showPage && <PdfView key={`${citation.documentId}:${citation.version}`} citation={citation} />}
    </aside>
  );
}
