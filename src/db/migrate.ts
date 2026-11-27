/**
 * Migration runner for Node-owned `api_*` tables.
 *
 *   npm run db:migrate              # apply pending migrations
 *   npm run db:migrate -- status    # list applied / pending
 *   npm run db:migrate -- rollback  # undo the last batch
 *
 * Production (compiled): node dist/db/migrate.js latest
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Knex } from 'knex';
import { env } from '../config/env.js';
import { flushLogs, logger } from '../logging/logger.js';
import { db } from './knex.js';

const here = fileURLToPath(import.meta.url);
const migrationsDirectory = path.join(path.dirname(here), 'migrations');
const migrationExtension = path.extname(here);

interface MigrationFile {
  name: string;
  path: string;
}

const migrationSource: Knex.MigrationSource<MigrationFile> = {
  async getMigrations() {
    const files = await readdir(migrationsDirectory);
    return files
      .filter((file) => path.extname(file) === migrationExtension)
      .sort()
      .map((file) => ({
        // Production and development must share the same history names.
        name: `${path.basename(file, path.extname(file))}.js`,
        path: path.join(migrationsDirectory, file),
      }));
  },
  getMigrationName: (migration) => migration.name,
  async getMigration(migration) {
    return import(pathToFileURL(migration.path).href);
  },
};

const config: Knex.MigratorConfig = {
  tableName: env.DB_MIGRATIONS_TABLE,
  migrationSource,
};

async function main(command: string): Promise<void> {
  switch (command) {
    case 'latest': {
      const [batch, applied] = await db.migrate.latest(config);
      logger.info({ batch, applied }, applied.length ? 'migrations applied' : 'already up to date');
      break;
    }
    case 'rollback': {
      const [batch, reverted] = await db.migrate.rollback(config);
      logger.info({ batch, reverted }, 'migrations rolled back');
      break;
    }
    case 'status': {
      const [completed, pending] = await db.migrate.list(config);
      logger.info(
        {
          completed: completed.map((m: { name: string }) => m.name),
          pending: pending.map((m: { name: string }) => m.name),
        },
        'migration status',
      );
      break;
    }
    default:
      throw new Error(`Unknown command "${command}". Use latest | status | rollback.`);
  }
}

main(process.argv[2] ?? 'latest')
  .catch((error) => {
    logger.error({ err: error }, 'migration failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.destroy();
    flushLogs();
  });
