import { defineConfig } from '@playwright/test';

// CMS_LOCAL_FIXTURE=1 pnpm exec playwright test -c playwright.cms.config.ts
if (process.env.CMS_LOCAL_FIXTURE !== '1') throw new Error('Use CMS_LOCAL_FIXTURE=1 for the isolated CMS fixture.');
const baseURL = 'http://127.0.0.1:4568';
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/cms.local.ts',
  workers: 1,
  retries: 0,
  timeout: 100_000,
  expect: { timeout: 15_000 },
  outputDir: 'work/cms-results',
  use: { baseURL, actionTimeout: 15_000, contextOptions: { serviceWorkers: 'block', reducedMotion: 'reduce' }, screenshot: 'only-on-failure' },
  projects: (['chromium', 'webkit'] as const).map(browserName => ({ name: browserName, use: { browserName } })),
  webServer: { command: 'node scripts/preview-cms-test.mjs', url: baseURL, reuseExistingServer: false, timeout: 120_000 },
});
