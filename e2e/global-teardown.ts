import { execFileSync } from 'node:child_process';

/** Removes the test accounts after the browser tests (see e2e/accounts.ts). */
export default function globalTeardown() {
  execFileSync(process.execPath, ['--import', 'tsx', 'e2e/accounts.ts', 'remove'], { stdio: 'inherit' });
}
