/**
 * npm run docs:api — regenerates docs/API_REFERENCE.md (+ .docx) and the Postman collection:
 * 1. runs the whole test suite with the example recorder on (API_EXAMPLES_FILE),
 * 2. builds the reference and collection from the OpenAPI document + the recordings.
 * Needs the local database (the tests clean up their own data).
 */
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const file = path.join(tmpdir(), `chakra-api-examples-${process.pid}.jsonl`);
rmSync(file, { force: true });
const run = (args: string[], env: NodeJS.ProcessEnv = {}) =>
  spawnSync('npx', args, { stdio: 'inherit', shell: true, env: { ...process.env, ...env } });

const tests = run(['vitest', 'run'], { API_EXAMPLES_FILE: file });
if (tests.status !== 0) {
  console.error('tests failed: documentation not regenerated');
  process.exit(tests.status ?? 1);
}
const generate = run(['tsx', 'scripts/generate-api-docs.ts', `"${file}"`], {
  LOG_TO_CONSOLE: 'false',
  LOG_TO_FILE: 'false',
  LOG_SQL_ENABLED: 'false',
});
// API contract audit of the same recordings (docs/API_CONTRACT_AUDIT.md, tracker R-A1)
run(['tsx', 'scripts/audit-api-contracts.ts', `"${file}"`]);
rmSync(file, { force: true });
if (generate.status !== 0) process.exit(generate.status ?? 1);
// Postman collection of the plan P1–P4 changes only (postman/chakra-api-changes-p1-p4.postman_collection.json)
const changes = run(['tsx', 'scripts/build-changes-collection.ts']);
if (changes.status !== 0) process.exit(changes.status ?? 1);
// Postman collection for the Android team (postman/chakra-api-mobile-changes.postman_collection.json)
const mobile = run(['tsx', 'scripts/build-mobile-collection.ts']);
if (mobile.status !== 0) process.exit(mobile.status ?? 1);
// Word version of the reference (docs/API_REFERENCE.docx)
const word = run(['tsx', 'scripts/generate-api-docx.ts']);
if (word.status !== 0) process.exit(word.status ?? 1);
// Word version of the hand-written UI integration guide (docs/UI_INTEGRATION_GUIDE.docx)
const guide = run(['tsx', 'scripts/generate-api-docx.ts', 'docs/UI_INTEGRATION_GUIDE.md']);
process.exit(guide.status ?? 1);
