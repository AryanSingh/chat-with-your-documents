import { runIngest } from './run';
import type { Ingest } from './types';

export { detectKind } from './detect';
export { embed } from './embed';
export { UnreadableFile } from './types';

export const ingest: Ingest = (bytes, kind, signal) => runIngest(bytes, kind, { signal });
