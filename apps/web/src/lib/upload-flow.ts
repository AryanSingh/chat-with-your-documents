import { LIMITS, type DocumentSummary } from '@app/shared';
import { ApiError, messageOf } from './api-error';

type Candidate = { id: string; name: string };
export type ConflictChoice = { kind: 'replace'; id: string } | { kind: 'keep_both' } | { kind: 'cancel' };

export type UploadDeps<F> = {
  upload: (file: F, options: { keepBoth: boolean }) => Promise<DocumentSummary>;
  replace: (documentId: string, file: F) => Promise<DocumentSummary>;
  choose: (fileName: string, candidates: Candidate[]) => Promise<ConflictChoice>;
};

export type UploadOutcome =
  | { kind: 'added'; document: DocumentSummary }
  | { kind: 'replaced'; document: DocumentSummary; name: string }
  | { kind: 'duplicate'; existing: string | null }
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string };

const isCode = (error: unknown, code: string): error is ApiError =>
  error instanceof ApiError && error.code === code;

async function attempt<F>(file: F & { name: string }, deps: UploadDeps<F>): Promise<UploadOutcome> {
  try {
    return { kind: 'added', document: await deps.upload(file, { keepBoth: false }) };
  } catch (error) {
    if (!isCode(error, 'possible_new_version')) throw error;
    const choice = await deps.choose(file.name, error.candidates);
    if (choice.kind === 'cancel') return { kind: 'cancelled' };
    if (choice.kind === 'keep_both') {
      return { kind: 'added', document: await deps.upload(file, { keepBoth: true }) };
    }
    const name = error.candidates.find((c) => c.id === choice.id)?.name ?? file.name;
    return { kind: 'replaced', name, document: await deps.replace(choice.id, file) };
  }
}

/** One file from picker to outcome, including the "is this a new version?" question. */
export async function runUpload<F extends { name: string; size: number }>(
  file: F,
  deps: UploadDeps<F>,
): Promise<UploadOutcome> {
  if (file.size > LIMITS.maxUploadBytes) {
    return { kind: 'failed', message: 'This file is larger than 50 MB.' };
  }
  try {
    return await attempt(file, deps);
  } catch (error) {
    if (isCode(error, 'duplicate')) {
      return { kind: 'duplicate', existing: error.candidates[0]?.name ?? null };
    }
    return { kind: 'failed', message: messageOf(error) };
  }
}
