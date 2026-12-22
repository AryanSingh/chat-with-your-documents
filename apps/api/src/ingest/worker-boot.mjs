// Worker threads do not reliably inherit the TypeScript loader (vitest, plain node), so register it here.
import { register } from 'tsx/esm/api';

register();
await import('./worker.ts');
