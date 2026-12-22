/** Run at image build time (`tsx src/ingest/download-model.ts`) so the model ships in the image. */
import { embed } from './embed';

await embed(['warm up'], 'passage');
console.log('embedding model ready');
