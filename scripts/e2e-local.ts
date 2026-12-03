/**
 * Browser tests of the panel on a LOCAL copy of the database (ADMIN_PANEL_PLAN.md A8 / A9).
 *
 *   1. copy .env.e2e.example to .env.e2e and fill in the local MySQL user and password
 *   2. npm run test:e2e:local
 *
 * Steps: refuses any DB_HOST that is not this computer → creates the database
 * when missing → imports the live dump (../u146367552_chakrayudha.sql) when the
 * database is empty → applies the API migrations → builds server and panel →
 * runs `playwright test`. The DB_* values of .env.e2e replace those of .env for
 * every step (dotenv never overrides variables that are already set), so the
 * staging database in .env is never touched.
 *
 *   --fresh   drop the local copy's tables and import the dump again first
 *   --tests   (npm run test:local, tracker DOC4) run the API test suite instead of the
 *             browser tests, always on a fresh import of the dump, so the tests never
 *             depend on shared staging data that other people change
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
import mysql from 'mysql2/promise';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, '.env.e2e');
if (!existsSync(file)) {
  console.error('Missing .env.e2e — copy .env.e2e.example and fill in the local MySQL user and password.');
  process.exit(1);
}
const local = parse(readFileSync(file));
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
if (!local.DB_HOST || !LOCAL_HOSTS.has(local.DB_HOST)) {
  console.error(`.env.e2e must point to this computer (DB_HOST localhost / 127.0.0.1), not "${local.DB_HOST ?? ''}".`);
  process.exit(1);
}
if (!local.DB_NAME || !local.DB_USER) {
  console.error('.env.e2e needs DB_NAME and DB_USER (and DB_PASSWORD when the user has one).');
  process.exit(1);
}

const env = { ...process.env, ...local, E2E_LOCAL_DB: '1' };
const run = (command: string, args: string[]) => {
  console.log(`\n> ${command} ${args.join(' ')}`);
  execFileSync(command, args, { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32' });
};

const connection = await mysql.createConnection({
  host: local.DB_HOST,
  port: Number(local.DB_PORT ?? 3306),
  user: local.DB_USER,
  password: local.DB_PASSWORD ?? '',
});
await connection.query(
  `CREATE DATABASE IF NOT EXISTS \`${local.DB_NAME.replace(/`/g, '``')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
);
const [tables] = (await connection.query('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ?', [
  local.DB_NAME,
])) as unknown as [{ n: number }[]];
await connection.end();

const testsOnly = process.argv.includes('--tests');
const fresh = testsOnly || process.argv.includes('--fresh');
if (fresh || Number(tables[0]?.n ?? 0) === 0) {
  run('npx', ['tsx', 'scripts/import-dump.ts', ...(fresh ? ['--force'] : [])]);
}
run('npm', ['run', 'build']);
run('node', ['dist/db/migrate.js', 'latest']);
if (testsOnly) {
  run('npx', ['vitest', 'run']);
} else {
  run('npm', ['run', 'build:admin']);
  run('npx', ['playwright', 'test']);
}
