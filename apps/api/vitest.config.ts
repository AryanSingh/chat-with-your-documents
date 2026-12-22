import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Parsing runs in worker threads and real PDFs, so the default 5 s is too tight.
  test: { include: ['test/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 30_000 },
});
