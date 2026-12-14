import { defineConfig } from '@playwright/test';

const PORT = 5301;

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: { timeout: 4_000 },
  fullyParallel: true,
  workers: 6,
  reporter: 'line',
  outputDir: 'node_modules/.cache/e2e',
  use: {
    baseURL: `http://localhost:${String(PORT)}`,
    viewport: { width: 1440, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
    actionTimeout: 6_000,
  },
  projects: [
    { name: 'editor', testIgnore: 'speed.spec.ts' },
    { name: 'speed', testMatch: 'speed.spec.ts', dependencies: ['editor'] },
  ],
  webServer: {
    command: `npm run dev -- --port ${String(PORT)} --strictPort`,
    cwd: 'example',
    port: PORT,
    reuseExistingServer: true,
  },
});
