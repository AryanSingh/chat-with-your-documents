/** Runs the embedding model. A thread of its own, because inference blocks whichever thread it is on. */
import { fileURLToPath } from 'node:url';
import { parentPort } from 'node:worker_threads';
import { env, pipeline } from '@huggingface/transformers';
import type { EmbedReply, EmbedRequest } from './embed';

const MODEL = 'Xenova/bge-small-en-v1.5';
/** BGE models were trained to expect this in front of search queries, not passages. */
const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';
const BATCH = 32;

async function load() {
  env.cacheDir = process.env.MODEL_CACHE_DIR ?? fileURLToPath(new URL('../../../../.models', import.meta.url));
  return pipeline('feature-extraction', MODEL, { dtype: 'q8' });
}
let extractor: ReturnType<typeof load> | undefined;

async function embed({ texts, as }: EmbedRequest): Promise<number[][]> {
  // A failed load (no network) is retried next time.
  extractor ??= load().catch((error: unknown) => {
    extractor = undefined;
    throw error;
  });
  const model = await extractor;
  const inputs = as === 'query' ? texts.map((t) => QUERY_PREFIX + t) : texts;
  const vectors: number[][] = [];
  for (let i = 0; i < inputs.length; i += BATCH) {
    const output = await model(inputs.slice(i, i + BATCH), { pooling: 'cls', normalize: true });
    vectors.push(...(output.tolist() as number[][]));
    output.dispose();
  }
  return vectors;
}

parentPort!.on('message', (request: EmbedRequest) => {
  const send = (reply: EmbedReply) => parentPort!.postMessage(reply);
  embed(request).then(
    (vectors) => send({ id: request.id, vectors }),
    (error: unknown) => send({ id: request.id, error: error instanceof Error ? error.message : 'embedding failed' }),
  );
});
