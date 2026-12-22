import type { DocumentSummary } from '@app/shared';
import { documentFacts, documentWarnings } from '@/lib/documents';
import { FileButton } from './file-button';

export type DocumentActions = {
  onChoose: (id: string, chosen: boolean) => void;
  onNewVersion: (id: string, file: File) => void;
  onOverview: (doc: DocumentSummary) => void;
  onDelete: (doc: DocumentSummary) => void;
  onRestore: (id: string) => void;
};

type Props = DocumentActions & { doc: DocumentSummary; chosen: boolean };

export function DocumentRow({ doc, chosen, ...actions }: Props) {
  const ready = doc.status === 'ready';
  return (
    <li aria-label={doc.name} className="border-b border-line px-4 py-3">
      <div className="flex items-start gap-2.5">
        <input
          type="checkbox"
          className="mt-1 size-4 shrink-0 accent-accent"
          aria-label={`Ask only chosen documents: ${doc.name}`}
          checked={chosen && ready}
          disabled={!ready}
          onChange={(e) => actions.onChoose(doc.id, e.target.checked)}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold break-words">{doc.name}</p>
          <p className="text-xs text-muted">{documentFacts(doc)}</p>
          {doc.status === 'processing' && (
            <p className="mt-1 text-xs font-medium text-accent motion-safe:animate-pulse">Processing…</p>
          )}
          {doc.status === 'failed' && (
            <p className="mt-1 text-xs text-danger">
              <span className="font-semibold">Failed.</span> {doc.failure}
            </p>
          )}
          {documentWarnings(doc).map((warning) => (
            <p key={warning} className="mt-1.5 rounded bg-warn-soft px-2 py-1 text-xs text-warn-ink">
              {warning}
            </p>
          ))}
          <div className="mt-1.5 -ml-8 flex flex-wrap *:px-1.5">
            {ready && (
              <button className="btn btn-quiet text-xs" onClick={() => actions.onOverview(doc)}>
                What’s in this?
              </button>
            )}
            {doc.canRestorePrevious && (
              <button className="btn btn-quiet text-xs" onClick={() => actions.onRestore(doc.id)}>
                Restore previous version
              </button>
            )}
            <FileButton
              className="btn btn-quiet text-xs"
              label={`Upload new version of ${doc.name}`}
              onFiles={([file]) => file && actions.onNewVersion(doc.id, file)}
            >
              New version
            </FileButton>
            <button
              className="btn btn-quiet text-xs hover:text-danger"
              aria-label={`Delete ${doc.name}`}
              onClick={() => actions.onDelete(doc)}
            >
              Delete
            </button>
          </div>
        </div>
      </div>
    </li>
  );
}
