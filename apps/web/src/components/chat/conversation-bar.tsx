import type { ConversationSummary } from '@app/shared';
import { useState } from 'react';

type Props = {
  list: ConversationSummary[];
  currentId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (conversation: ConversationSummary) => void;
};

export function ConversationBar({ list, currentId, onOpen, onNew, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const current = list.find((c) => c.id === currentId);
  return (
    <div className="relative border-b border-line bg-surface" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <div className="flex items-center gap-2 px-4 py-2">
        <button
          className="btn btn-quiet"
          aria-expanded={open}
          aria-controls="conversation-list"
          onClick={() => setOpen(!open)}
        >
          Conversations ({list.length})
        </button>
        <p className="invisible min-w-0 flex-1 truncate text-center text-sm font-medium sm:visible">{current?.title}</p>
        <button
          className="btn shrink-0 whitespace-nowrap"
          onClick={() => {
            setOpen(false);
            onNew();
          }}
        >
          New conversation
        </button>
      </div>
      {open && (
        <ul
          id="conversation-list"
          aria-label="Conversations"
          className="absolute top-full right-0 left-0 z-20 max-h-80 overflow-y-auto border-b border-line bg-raised shadow-lg"
        >
          {!list.length && <li className="px-4 py-3 text-sm text-muted">No conversations yet.</li>}
          {list.map((c) => (
            <li key={c.id} className="flex items-center gap-2 border-t border-line px-2">
              <button
                className="min-h-11 min-w-0 flex-1 truncate px-2 text-left text-sm aria-[current]:font-semibold"
                aria-current={c.id === currentId || undefined}
                onClick={() => {
                  setOpen(false);
                  onOpen(c.id);
                }}
              >
                {c.title}
              </button>
              <button
                className="btn btn-quiet text-xs hover:text-danger"
                aria-label={`Delete conversation ${c.title}`}
                onClick={() => onDelete(c)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
