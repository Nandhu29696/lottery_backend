import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Integration files share one database: run files one at a time so their data never
    // interferes. Concurrency is still tested inside files (parallel requests).
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      // Tests never write log files and stay quiet on the console.
      LOG_TO_FILE: 'false',
      LOG_TO_CONSOLE: 'false',
      API_DOCS_ENABLED: 'true',
      // Auth: console SMS, no dev bypass, no cooldown / tight limits
      // (cooldown and rate limits have their own test file that overrides these).
      SMS_PROVIDER: 'console',
      OTP_DEV_BYPASS_CODE: '',
      OTP_RESEND_COOLDOWN_SECONDS: '0',
      LEGACY_RETURN_OTP: 'true',
      API_RETURN_OTP: 'true',
      RATE_LIMIT_GLOBAL_MAX: '100000',
      RATE_LIMIT_OTP_MAX: '100000',
      RATE_LIMIT_LOGIN_MAX: '100000',
      RATE_LIMIT_LOGIN_ACCOUNT_MAX: '100000',
      RATE_LIMIT_REFRESH_MAX: '100000',
      RATE_LIMIT_PURCHASE_MAX: '100000',
      RATE_LIMIT_WALLET_MAX: '100000',
      RATE_LIMIT_STORE: 'memory',
      METRICS_TOKEN: '',
      // older result tests publish in one step; test/integration/approvals-results.test.ts turns the pre-check on
      RESULT_PRECHECK_REQUIRED: 'false',
      // Uploaded test files go to a throw-away folder (deleted by the tests).
      UPLOAD_ROOT: './storage/test-uploads',
      UPLOAD_PUBLIC_BASE_URL: 'http://localhost:4000/uploads',
      // Admin panel: a tiny fixture instead of the real build (tests do not depend on npm run build:admin)
      ADMIN_UI_ENABLED: 'true',
      ADMIN_UI_DIR: './test/fixtures/admin-ui',
      ADMIN_UI_IDLE_MINUTES: '25',
    },
    testTimeout: 20000,
  },
});
