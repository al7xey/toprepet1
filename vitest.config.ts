import { defineConfig } from 'vitest/config';

// Сквозные проверки лежат в e2e/ и запускаются отдельно (pnpm e2e).
export default defineConfig({
  cacheDir: 'work/cache/vitest',
  test: {
    include: ['frontend/src/**/*.test.{ts,tsx}'],
    // A contract scenario includes several real logins, database writes and HTTP
    // calls. A 5 s timeout left cookies changing during the following scenario.
    ...(process.env.CONTRACT_API_URL ? { testTimeout: 20_000 } : {}),
  },
});
