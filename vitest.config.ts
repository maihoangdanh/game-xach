import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', 'apps/web/e2e/**', '.tools/**', 'graphify-out/**'],
    // Native PostgreSQL and 1,400 generated games should not contend for the same CPU.
    fileParallelism: false,
    // Avoid stale Windows ACLs on transformed modules across sandbox/elevated runs.
    fsModuleCache: false,
    testTimeout: 15_000,
  },
});
