import { useCallback, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { messageOf } from '@/lib/api-error';
import { runUpload, type ConflictChoice, type UploadOutcome } from '@/lib/upload-flow';

export type UploadItem = {
  key: number;
  name: string;
  progress: number;
  /** Set once there is something the user should read. */
  note: { tone: 'info' | 'error'; text: string } | null;
};
export type Conflict = {
  fileName: string;
  candidates: { id: string; name: string }[];
  resolve: (choice: ConflictChoice) => void;
};

function noteFor(outcome: UploadOutcome): UploadItem['note'] {
  if (outcome.kind === 'failed') return { tone: 'error', text: outcome.message };
  if (outcome.kind !== 'duplicate') return null;
  const where = outcome.existing ? ` as ${outcome.existing}` : '';
  return { tone: 'info', text: `Not added: you already uploaded this file${where}.` };
}

export function useUploads(onChanged: () => void) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const nextKey = useRef(0);
  // One file at a time, so there is never more than one question on screen.
  const queue = useRef(Promise.resolve());

  const patch = useCallback((key: number, change: Partial<UploadItem>) => {
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }, []);
  const dismiss = useCallback((key: number) => {
    setItems((list) => list.filter((item) => item.key !== key));
  }, []);

  const enqueue = useCallback(
    (file: File, task: (onProgress: (p: number) => void) => Promise<UploadOutcome>) => {
      const key = nextKey.current++;
      setItems((list) => [...list, { key, name: file.name, progress: 0, note: null }]);
      queue.current = queue.current.then(async () => {
        const outcome = await task((progress) => patch(key, { progress }));
        const note = noteFor(outcome);
        if (note) patch(key, { note });
        else dismiss(key);
        onChanged();
      });
    },
    [dismiss, onChanged, patch],
  );

  const add = useCallback(
    (files: Iterable<File>) => {
      for (const file of files) {
        enqueue(file, (onProgress) =>
          runUpload(file, {
            upload: (f, { keepBoth }) => api.upload(f, keepBoth, onProgress),
            replace: (id, f) => api.replace(id, f, onProgress),
            choose: (fileName, candidates) =>
              new Promise((resolve) => {
                setConflict({
                  fileName,
                  candidates,
                  resolve: (choice) => {
                    setConflict(null);
                    resolve(choice);
                  },
                });
              }),
          }),
        );
      }
    },
    [enqueue],
  );

  const addVersion = useCallback(
    (documentId: string, file: File) => {
      // The user already said which document this replaces, so it goes straight to /versions.
      enqueue(file, async (onProgress) => {
        try {
          const document = await api.replace(documentId, file, onProgress);
          return { kind: 'replaced', name: document.name, document };
        } catch (error) {
          return { kind: 'failed', message: messageOf(error) };
        }
      });
    },
    [enqueue],
  );

  return { items, conflict, add, addVersion, dismiss };
}
