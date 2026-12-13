import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Keep the local PostgreSQL gate deterministic, independent of demo projects.
export default defineConfig({
  ...base,
  // Wait for the settled HTTP UI on runners that also build the app.
  expect: { ...base.expect, timeout: 15_000 },
  projects: [
    {
      name: 'phone-compact',
      use: {
        viewport: { width: 320, height: 568 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      name: 'phone',
      use: {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      name: 'tablet',
      use: {
        viewport: { width: 768, height: 1024 },
        hasTouch: true,
        isMobile: true,
      },
    },
    { name: 'laptop', use: { viewport: { width: 1024, height: 768 } } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
