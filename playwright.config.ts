import { defineConfig } from '@playwright/test';

/**
 * Browser tests of the admin / agent panel (ADMIN_PANEL_PLAN.md phase A9).
 *
 *   npm run test:e2e        (builds the server and the panel first)
 *
 * Starts the built server on E2E_PORT with background jobs off, creates its own
 * test accounts (e2e/accounts.ts) and removes them afterwards. The tests only read:
 * they sign in, open every screen of each role, and check refusals — nothing is
 * accepted, paid, declared or deleted. Uses the installed Microsoft Edge by default
 * (no browser download); set E2E_BROWSER_CHANNEL=chrome or chromium elsewhere.
 */
const port = Number(process.env.E2E_PORT ?? 4300);

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.e2e\.ts$/,
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: `http://localhost:${port}`,
    channel: process.env.E2E_BROWSER_CHANNEL ?? 'msedge',
    headless: true,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  outputDir: './e2e/.results',
  webServer: {
    command: 'node dist/server.js',
    url: `http://localhost:${port}/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...(process.env as Record<string, string>),
      PORT: String(port),
      JOBS_MODE: 'off',
      ADMIN_UI_ENABLED: 'true',
      LOG_TO_CONSOLE: 'false',
      RATE_LIMIT_LOGIN_MAX: '1000',
      RATE_LIMIT_LOGIN_ACCOUNT_MAX: '1000',
      RATE_LIMIT_REFRESH_MAX: '1000',
    },
  },
});
