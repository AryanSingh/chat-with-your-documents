import { parentPort, workerData } from 'node:worker_threads';
import type { DocumentKind } from '@app/shared';
import { parse } from './parse';
import type { WorkerReply } from './run';
import { UnreadableFile } from './types';

const { bytes, kind } = workerData as { bytes: Uint8Array; kind: DocumentKind };

const reply: WorkerReply = await parse(bytes, kind).then(
  (result) => ({ ok: true as const, result }),
  (error: unknown) => ({
    ok: false as const,
    unreadable: error instanceof UnreadableFile,
    message: error instanceof Error ? error.message : String(error),
  }),
);
parentPort!.postMessage(reply);
