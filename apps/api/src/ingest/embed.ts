import { Worker } from 'node:worker_threads';
import type { Embed } from './types';

export type EmbedRequest = { id: number; texts: string[]; as: 'passage' | 'query' };
export type EmbedReply = { id: number; vectors: number[][] } | { id: number; error: string };
type Waiting = { resolve: (vectors: number[][]) => void; reject: (error: Error) => void };

let worker: Worker | undefined;
let nextId = 0;
const waiting = new Map<number, Waiting>();

/** One long-lived thread, started on first use and replaced if it dies. */
function start(): Worker {
  const started = new Worker(new URL('./embed-boot.mjs', import.meta.url));
  const died = (error: Error) => {
    if (worker !== started) return;
    worker = undefined;
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  };
  started.on('message', (reply: EmbedReply) => {
    const caller = waiting.get(reply.id);
    waiting.delete(reply.id);
    if (waiting.size === 0) started.unref();
    if ('vectors' in reply) caller?.resolve(reply.vectors);
    else caller?.reject(new Error(reply.error));
  });
  started.on('error', died);
  started.on('exit', () => died(new Error('the embedding thread stopped')));
  return started;
}

export const embed: Embed = (texts, as) => {
  if (texts.length === 0) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    worker ??= start();
    worker.ref(); // keep the process alive only while someone is waiting
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, texts, as } satisfies EmbedRequest);
  });
};
