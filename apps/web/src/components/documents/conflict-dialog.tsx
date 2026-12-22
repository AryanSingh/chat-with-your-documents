import { Dialog } from '@/components/ui/dialog';
import type { Conflict } from '@/hooks/use-uploads';

export function ConflictDialog({ conflict }: { conflict: Conflict }) {
  const { fileName, candidates, resolve } = conflict;
  const cancel = () => resolve({ kind: 'cancel' });
  return (
    <Dialog
      title={candidates.length === 1 ? `Is this a new version of ${candidates[0]?.name}?` : 'Is this a new version?'}
      onClose={cancel}
    >
      <p className="mt-2 text-sm break-words text-muted">
        You are uploading “{fileName}”. Replacing means answers stop using the old file.
      </p>
      <div className="mt-4 flex flex-col gap-2">
        {candidates.map((c) => (
          <button key={c.id} className="btn btn-primary break-all" onClick={() => resolve({ kind: 'replace', id: c.id })}>
            Replace {c.name}
          </button>
        ))}
        <button className="btn" onClick={() => resolve({ kind: 'keep_both' })}>
          Keep both
        </button>
        <button className="btn btn-quiet" onClick={cancel}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}
