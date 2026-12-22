import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const preload = fileURLToPath(new URL('../scripts/client-address.mjs', import.meta.url));
const probe = `
  const server = require('node:http').createServer((q, r) => r.end(q.headers['x-forwarded-for']));
  server.listen(0, '127.0.0.1', async () => {
    const reply = await fetch('http://127.0.0.1:' + server.address().port, { headers: { 'x-forwarded-for': '203.0.113.9' } });
    console.log(await reply.text());
    process.exit();
  });`;
const seen = (trust?: string) =>
  spawnSync(process.execPath, ['--import', preload, '-e', probe], { encoding: 'utf8', env: { ...process.env, TRUST_PROXY: trust } }).stdout.trim();

it('ignores an address the visitor made up', () => expect(seen()).toBe('127.0.0.1'));
it('believes the proxy when one is configured', () => expect(seen('true')).toBe('203.0.113.9'));
