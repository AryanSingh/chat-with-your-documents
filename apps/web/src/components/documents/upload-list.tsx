import type { UploadItem } from '@/hooks/use-uploads';

export function UploadList({ items, onDismiss }: { items: UploadItem[]; onDismiss: (key: number) => void }) {
  if (!items.length) return null;
  return (
    <ul aria-label="Uploads" aria-live="polite" className="border-b border-line">
      {items.map((item) => (
        <li key={item.key} className="px-4 py-2 text-sm">
          <p className="font-medium break-all">{item.name}</p>
          {item.note ? (
            <div className="flex items-start justify-between gap-2">
              <p className={item.note.tone === 'error' ? 'text-danger' : 'text-muted'}>{item.note.text}</p>
              <button className="btn btn-quiet" aria-label={`Dismiss ${item.name}`} onClick={() => onDismiss(item.key)}>
                Dismiss
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-muted">
              <progress
                className="h-1.5 flex-1 accent-accent"
                max={1}
                value={item.progress}
                aria-label={`Uploading ${item.name}`}
              />
              <span className="tabular-nums">{Math.round(item.progress * 100)}%</span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
