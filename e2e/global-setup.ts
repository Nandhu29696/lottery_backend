import { execFileSync } from 'node:child_process';

/** Creates the test accounts before the browser tests (see e2e/accounts.ts). */
export default function globalSetup() {
  execFileSync(process.execPath, ['--import', 'tsx', 'e2e/accounts.ts', 'create'], { stdio: 'inherit' });
}
