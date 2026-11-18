import { execFileSync } from 'node:child_process';
import { config } from 'dotenv';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Creates the test accounts before the browser tests (see e2e/accounts.ts) —
 * only on a database on this computer (`npm run test:e2e:local`), because the
 * accounts include a temporary super admin. A shared database needs
 * E2E_ALLOW_REMOTE_DB=1, set deliberately by its owner.
 */
export default function globalSetup() {
  config({ quiet: true }); // same settings the server and e2e/accounts.ts read (never overrides set values)
  const host = process.env.DB_HOST ?? '';
  if (!LOCAL_HOSTS.has(host) && process.env.E2E_ALLOW_REMOTE_DB !== '1') {
    throw new Error(
      `Browser tests create temporary accounts; DB_HOST "${host}" is not this computer. ` +
        'Use `npm run test:e2e:local` (local copy from .env.e2e) or set E2E_ALLOW_REMOTE_DB=1 deliberately.',
    );
  }
  execFileSync(process.execPath, ['--import', 'tsx', 'e2e/accounts.ts', 'create'], { stdio: 'inherit' });
}
