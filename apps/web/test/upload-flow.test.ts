import type { DocumentSummary } from '@app/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { runUpload, type UploadDeps } from '@/lib/upload-flow';

const doc = (name: string): DocumentSummary => ({
  id: 'new',
  name,
  kind: 'pdf',
  version: 1,
  status: 'processing',
  failure: null,
  canRestorePrevious: false,
  pageCount: null,
  pagesWithoutText: [],
  hasAiDirectedText: false,
  uploadedAt: '2026-12-22T00:00:00Z',
});

const candidates = [{ id: 'old', name: 'policy.pdf' }];
const conflict = () => new ApiError(409, 'possible_new_version', 'Looks like a new version', candidates);
const file = { name: 'policy_v2.pdf', size: 10 };

const deps = (over: Partial<UploadDeps<typeof file>> = {}): UploadDeps<typeof file> => ({
  upload: vi.fn(async () => doc(file.name)),
  replace: vi.fn(async () => doc(file.name)),
  choose: vi.fn(async () => ({ kind: 'cancel' }) as const),
  ...over,
});

describe('runUpload', () => {
  it('adds a new document without asking anything', async () => {
    const d = deps();
    expect(await runUpload(file, d)).toMatchObject({ kind: 'added' });
    expect(d.choose).not.toHaveBeenCalled();
  });

  it('asks on a possible new version and replaces the chosen document', async () => {
    const d = deps({
      upload: vi.fn().mockRejectedValueOnce(conflict()),
      choose: vi.fn(async () => ({ kind: 'replace', id: 'old' }) as const),
    });
    expect(await runUpload(file, d)).toMatchObject({ kind: 'replaced', name: 'policy.pdf' });
    expect(d.choose).toHaveBeenCalledWith(file.name, candidates);
    expect(d.replace).toHaveBeenCalledWith('old', file);
  });

  it('keeps both by uploading again with onConflict', async () => {
    const upload = vi.fn().mockRejectedValueOnce(conflict()).mockResolvedValueOnce(doc(file.name));
    const d = deps({ upload, choose: vi.fn(async () => ({ kind: 'keep_both' }) as const) });
    expect(await runUpload(file, d)).toMatchObject({ kind: 'added' });
    expect(upload).toHaveBeenLastCalledWith(file, { keepBoth: true });
  });

  it('uploads nothing more when cancelled', async () => {
    const upload = vi.fn().mockRejectedValueOnce(conflict());
    const d = deps({ upload });
    expect(await runUpload(file, d)).toEqual({ kind: 'cancelled' });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(d.replace).not.toHaveBeenCalled();
  });

  it('reports a duplicate by the name it already has', async () => {
    const d = deps({
      upload: vi.fn().mockRejectedValue(new ApiError(409, 'duplicate', 'dup', candidates)),
    });
    expect(await runUpload(file, d)).toEqual({ kind: 'duplicate', existing: 'policy.pdf' });
  });

  it('reports a duplicate found while replacing', async () => {
    const d = deps({
      upload: vi.fn().mockRejectedValue(conflict()),
      replace: vi.fn().mockRejectedValue(new ApiError(409, 'duplicate', 'dup', candidates)),
      choose: vi.fn(async () => ({ kind: 'replace', id: 'old' }) as const),
    });
    expect(await runUpload(file, d)).toMatchObject({ kind: 'duplicate' });
  });

  it('refuses an oversized file before sending a byte', async () => {
    const d = deps();
    const result = await runUpload({ name: 'big.pdf', size: 50 * 1024 * 1024 + 1 }, d);
    expect(result).toEqual({ kind: 'failed', message: 'This file is larger than 50 MB.' });
    expect(d.upload).not.toHaveBeenCalled();
  });

  it('passes on the reason when the server refuses', async () => {
    const d = deps({
      upload: vi.fn().mockRejectedValue(new ApiError(415, 'unsupported_file', 'Not a PDF.')),
    });
    expect(await runUpload(file, d)).toEqual({ kind: 'failed', message: 'Not a PDF.' });
  });
});
