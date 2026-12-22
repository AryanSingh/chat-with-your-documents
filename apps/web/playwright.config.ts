import { defineConfig } from '@playwright/test';

// E2E_BASE_URL points the smoke test at a running stack; without it we start the app and a mock API.
const external = process.env.E2E_BASE_URL;
const WEB = 4310;
const API = 4311;

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.spec.ts',
  timeout: external ? 180_000 : 30_000,
  expect: { timeout: external ? 120_000 : 8_000 },
  reporter: 'list',
  workers: 4,
  use: { baseURL: external ?? `http://localhost:${WEB}`, trace: 'retain-on-failure' },
  webServer: external
    ? []
    : [
        {
          command: 'node e2e/mock-api.ts',
          url: `http://127.0.0.1:${API}/api/health`,
          env: { MOCK_PORT: String(API) },
          reuseExistingServer: false,
        },
        {
          command: 'npm run build && npm run start',
          url: `http://localhost:${WEB}/login`,
          env: { PORT: String(WEB), API_URL: `http://127.0.0.1:${API}` },
          reuseExistingServer: false,
          timeout: 180_000,
        },
      ],
});
