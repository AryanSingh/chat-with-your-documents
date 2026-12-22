import { Worker } from 'node:worker_threads';
import type { DocumentKind } from '@app/shared';
import { UnreadableFile, type IngestResult } from './types';

export type WorkerReply = { ok: true; result: IngestResult } | { ok: false; unreadable: boolean; message: string };
export type RunOptions = { signal?: AbortSignal; timeoutMs?: number; maxHeapMb?: number };

/** Parses in a worker thread, so a hostile or huge file cannot stall or crash the server. */
export function runIngest(bytes: Uint8Array, kind: DocumentKind, options: RunOptions = {}): Promise<IngestResult> {
  const { signal, timeoutMs = 120_000, maxHeapMb = 1024 } = options;
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const data = new Uint8Array(bytes);
    const worker = new Worker(new URL('./worker-boot.mjs', import.meta.url), {
      workerData: { bytes: data, kind },
      transferList: [data.buffer],
      resourceLimits: { maxOldGenerationSizeMb: maxHeapMb },
    });
    let settled = false;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      void worker.terminate();
      settle();
    };
    const fail = (message: string) => finish(() => reject(new UnreadableFile(message)));
    const onAbort = () => finish(() => reject(signal!.reason));
    const timer = setTimeout(() => fail('This file took too long to read. Try a smaller one.'), timeoutMs);
    signal?.addEventListener('abort', onAbort);

    worker.once('message', (reply: WorkerReply) =>
      finish(() => {
        if (reply.ok) resolve(reply.result);
        else reject(reply.unreadable ? new UnreadableFile(reply.message) : new Error(reply.message));
      }),
    );
    worker.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ERR_WORKER_OUT_OF_MEMORY') fail('This file is too large or complex to read.');
      else finish(() => reject(error));
    });
    worker.once('exit', () => fail('We could not read this file.'));
  });
}
