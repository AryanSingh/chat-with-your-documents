// Runs the standalone build. Next leaves static files out of it, so put them beside the server.
import { cpSync } from 'node:fs';
import { join } from 'node:path';

const web = join(import.meta.dirname, '..');
const built = join(web, '.next/standalone/apps/web');

cpSync(join(web, '.next/static'), join(built, '.next/static'), { recursive: true });
cpSync(join(web, 'public'), join(built, 'public'), { recursive: true });

// Shells set HOSTNAME to the machine name, which Next would bind to.
process.env.HOSTNAME = process.env.HOST ?? '0.0.0.0';
await import('./client-address.mjs');
await import(join(built, 'server.js'));
