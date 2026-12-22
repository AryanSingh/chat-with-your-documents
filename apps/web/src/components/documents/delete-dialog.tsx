import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';

type Props = { name: string; onCancel: () => void; onConfirm: () => Promise<void> };

export function DeleteDialog({ name, onCancel, onConfirm }: Props) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={`Delete ${name}?`} onClose={onCancel}>
      <p className="mt-2 text-sm">This permanently erases:</p>
      <ul className="mt-1 list-disc pl-5 text-sm">
        <li>the file</li>
        <li>the text taken from it</li>
        <li>answers that cite it</li>
      </ul>
      <p className="mt-2 text-sm text-muted">It can’t be undone.</p>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn" onClick={onCancel} autoFocus>
          Cancel
        </button>
        <button
          className="btn btn-danger"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onConfirm();
          }}
        >
          {busy ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </Dialog>
  );
}
