/**
 * Loads a phpMyAdmin SQL dump into the database configured in .env.
 *
 *   npm run db:import                         # default dump: ../u146367552_chakrayudha.sql
 *   npm run db:import -- path/to/dump.sql
 *   npm run db:import -- path/to/dump.sql --force   # drop existing tables first
 *
 * The dump file itself is never modified. When the target server is MySQL
 * (not MariaDB), MariaDB-only syntax is rewritten in memory before execution.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import mysql from 'mysql2/promise';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadDotenv({ path: path.join(projectRoot, '.env'), quiet: true });

const args = process.argv.slice(2);
const force = args.includes('--force');
const dumpPath = path.resolve(
  projectRoot,
  args.find((arg) => !arg.startsWith('--')) ?? '../u146367552_chakrayudha.sql',
);

const { DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD } = process.env;
if (!DB_HOST || !DB_NAME || !DB_USER) {
  console.error('DB_HOST, DB_NAME and DB_USER must be set in .env');
  process.exit(1);
}

/** MariaDB accepts expression defaults without parentheses; MySQL 8 does not. */
function toMysqlCompatible(sql: string): { sql: string; changes: string[] } {
  const changes: string[] = [];
  const fixed = sql.replace(
    /(`[^`]+`\s+date\s+(?:NOT NULL\s+)?DEFAULT\s+)current_timestamp\(\)/gi,
    (_match, prefix: string) => {
      changes.push(`${prefix.trim()} current_timestamp() -> (CURRENT_DATE)`);
      return `${prefix}(CURRENT_DATE)`;
    },
  );
  return { sql: fixed, changes };
}

async function main(): Promise<void> {
  const connection = await mysql.createConnection({
    host: DB_HOST,
    port: Number(DB_PORT ?? 3306),
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    multipleStatements: true,
    charset: 'utf8mb4',
    connectTimeout: 15000,
  });

  try {
    const [[server]] = (await connection.query('SELECT VERSION() AS version')) as unknown as [[{ version: string }]];
    const isMariaDb = /mariadb/i.test(server.version);
    console.log(`Server: ${server.version} (${isMariaDb ? 'MariaDB' : 'MySQL'}) · database: ${DB_NAME}`);

    const [existing] = (await connection.query(
      'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?',
      [DB_NAME],
    )) as unknown as [{ name: string }[]];

    if (existing.length > 0 && !force) {
      console.error(
        `Database "${DB_NAME}" already has ${existing.length} tables. Nothing was changed.\n` +
          'Re-run with --force to drop them and import again.',
      );
      process.exitCode = 1;
      return;
    }

    if (existing.length > 0) {
      console.log(`--force: dropping ${existing.length} existing tables`);
      const drops = existing.map(({ name }) => `DROP TABLE IF EXISTS \`${name.replace(/`/g, '``')}\`;`).join('\n');
      await connection.query(`SET FOREIGN_KEY_CHECKS = 0;\n${drops}\nSET FOREIGN_KEY_CHECKS = 1;`);
    }

    let sql = readFileSync(dumpPath, 'utf8');
    console.log(`Dump: ${dumpPath} (${(sql.length / 1024 / 1024).toFixed(2)} MB)`);

    if (!isMariaDb) {
      const result = toMysqlCompatible(sql);
      sql = result.sql;
      for (const change of result.changes) console.log(`  MySQL compatibility: ${change}`);
    }

    const started = Date.now();
    await connection.query(sql);
    console.log(`Imported in ${((Date.now() - started) / 1000).toFixed(1)} s`);

    const [tables] = (await connection.query(
      'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
      [DB_NAME],
    )) as unknown as [{ name: string }[]];

    let totalRows = 0;
    console.log(`\n${tables.length} tables:`);
    for (const { name } of tables) {
      const [[row]] = (await connection.query(`SELECT COUNT(*) AS n FROM \`${name}\``)) as unknown as [[{ n: number }]];
      totalRows += Number(row.n);
      console.log(`  ${name.padEnd(32)} ${String(row.n).padStart(6)}`);
    }
    console.log(`Total rows: ${totalRows}`);
  } finally {
    await connection.end();
  }
}

main().catch((error: Error & { code?: string; sqlMessage?: string }) => {
  console.error(`Import failed: ${error.code ?? ''} ${error.sqlMessage ?? error.message}`);
  process.exit(1);
});
