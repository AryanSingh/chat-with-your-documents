import { fileURLToPath } from 'node:url';
import { env, pipeline } from '@huggingface/transformers';
import type { Embed } from './types';

export const EMBEDDING_MODEL = 'Xenova/bge-small-en-v1.5';
/** BGE models were trained to expect this in front of search queries, not passages. */
const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';
const BATCH = 32;

async function load() {
  env.cacheDir = process.env.MODEL_CACHE_DIR ?? fileURLToPath(new URL('../../../../.models', import.meta.url));
  return pipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'q8' });
}

let extractor: ReturnType<typeof load> | undefined;

/** Loaded once, on first use. A failed load (no network) is retried next time. */
export const loadModel = () =>
  (extractor ??= load().catch((error: unknown) => {
    extractor = undefined;
    throw error;
  }));

export const embed: Embed = async (texts, as) => {
  if (!texts.length) return [];
  const model = await loadModel();
  const inputs = as === 'query' ? texts.map((t) => QUERY_PREFIX + t) : texts;
  const vectors: number[][] = [];
  for (let i = 0; i < inputs.length; i += BATCH) {
    const output = await model(inputs.slice(i, i + BATCH), { pooling: 'cls', normalize: true });
    vectors.push(...(output.tolist() as number[][]));
    output.dispose();
  }
  return vectors;
};
