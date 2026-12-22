import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  testDir: './e2e', testMatch: '**/*.spec.ts', fullyParallel: false, workers: 1,
  timeout: 90000, expect: { timeout: 15000 },
  outputDir: '../../.test-data/browser-results',
  globalTeardown: './e2e/teardown.ts',
  use: { baseURL: 'http://127.0.0.1:5173', headless: true, viewport: { width: 1440, height: 1050 }, trace: 'retain-on-failure' },
  webServer: { command: 'node apps/web/e2e/serve.ts', cwd: fileURLToPath(new URL('../../', import.meta.url)), url: 'http://127.0.0.1:5173', reuseExistingServer: false, timeout: 120000 },
});
