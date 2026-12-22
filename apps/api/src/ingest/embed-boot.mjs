// See worker-boot.mjs: threads need the TypeScript loader registered for themselves.
import { register } from 'tsx/esm/api';

register();
await import('./embed-worker.ts');
