import type { DocumentSummary } from '@app/shared';
import type { UploadItem } from '@/hooks/use-uploads';
import { DocumentRow, type DocumentActions } from './document-row';
import { FileButton } from './file-button';
import { UploadList } from './upload-list';

type Props = DocumentActions & {
  documents: DocumentSummary[] | null;
  error: string | null;
  chosen: ReadonlySet<string>;
  uploads: UploadItem[];
  dragging: boolean;
  onFiles: (files: File[]) => void;
  onDismissUpload: (key: number) => void;
};

export function DocumentsPanel(props: Props) {
  const { documents, error, chosen, uploads, dragging, onFiles, onDismissUpload, ...actions } = props;
  return (
    <section
      aria-labelledby="documents-title"
      className={`flex h-full min-h-0 flex-col bg-surface ${dragging ? 'outline-2 -outline-offset-4 outline-accent outline-dashed' : ''}`}
    >
      <div className="border-b border-line px-4 py-3">
        <h2 id="documents-title" className="text-sm font-semibold">
          Documents
        </h2>
        <FileButton className="btn btn-primary mt-2 w-full" multiple onFiles={onFiles}>
          Upload documents
        </FileButton>
        <p className="mt-1.5 text-xs text-muted">
          {dragging ? 'Drop to upload.' : 'Or drop files here. PDF, Word, text or Markdown, up to 50 MB.'}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <UploadList items={uploads} onDismiss={onDismissUpload} />
        {error && (
          <p role="alert" className="px-4 py-3 text-sm text-danger">
            {error}
          </p>
        )}
        {documents === null && !error && <p className="px-4 py-3 text-sm text-muted">Loading…</p>}
        {documents?.length === 0 && !uploads.length && (
          <p className="px-4 py-3 text-sm text-muted">Nothing uploaded yet.</p>
        )}
        <ul>
          {documents?.map((doc) => (
            <DocumentRow key={doc.id} doc={doc} chosen={chosen.has(doc.id)} {...actions} />
          ))}
        </ul>
      </div>
    </section>
  );
}
