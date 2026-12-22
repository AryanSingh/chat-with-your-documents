import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

// Installing on one machine can prune other platforms' binaries from the lockfile. `npm ci`
// then succeeds and the app fails at start, but only on somebody else's computer.
it.each(['linux-x64', 'linux-arm64', 'darwin-arm64', 'darwin-x64', 'win32-x64'])('the lockfile covers %s', async (platform) => {
  const lock = JSON.parse(await readFile(new URL('../../../package-lock.json', import.meta.url), 'utf8')) as { packages: Record<string, unknown> };
  const names = Object.keys(lock.packages);
  for (const family of ['@img/sharp-', '@next/swc-', 'lightningcss-', '@esbuild/']) {
    expect(names.some((n) => n.includes(`node_modules/${family}${platform}`)), `${family}${platform}`).toBe(true);
  }
});
