/**
 * Migration runner for Node-owned `api_*` tables.
 *
 *   npm run db:migrate              # apply pending migrations
 *   npm run db:migrate -- status    # list applied / pending
 *   npm run db:migrate -- rollback  # undo the last batch
 *
 * Production (compiled): node dist/db/migrate.js latest
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { flushLogs, logger } from '../logging/logger.js';
import { db } from './knex.js';
const here = fileURLToPath(import.meta.url);
const config = {
    directory: path.join(path.dirname(here), 'migrations'),
    tableName: env.DB_MIGRATIONS_TABLE,
    // .ts when run through tsx, .js when run from dist/
    loadExtensions: [path.extname(here)],
};
async function main(command) {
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
            logger.info({
                completed: completed.map((m) => m.name),
                pending: pending.map((m) => m.file),
            }, 'migration status');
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
//# sourceMappingURL=migrate.js.map