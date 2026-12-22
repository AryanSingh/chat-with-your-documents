import type { DocumentSummary } from '@app/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { messageOf } from '@/lib/api-error';
import { needsPolling } from '@/lib/documents';

const POLL_MS = 1500;

export function useDocuments(enabled: boolean) {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDocuments(await api.documents());
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  const polling = needsPolling(documents ?? []);
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [polling, refresh]);

  return { documents, error, refresh };
}
