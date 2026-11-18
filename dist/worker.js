import { env, productionWarnings } from './config/env.js';
import { db, pingDatabase } from './db/knex.js';
import { Scheduler } from './jobs/scheduler.js';
import { flushLogs, loggers } from './logging/logger.js';
/**
 * Scheduled-jobs process. Run exactly ONE (PM2 app "chakra-worker", fork mode),
 * separate from the API cluster:   node dist/worker.js
 * JOBS_MODE: off | shadow (check PHP's cron, write nothing) | live (Node does the work).
 */
const log = loggers.job;
let scheduler;
let stopping = false;
async function shutdown(reason, exitCode = 0) {
    if (stopping)
        return;
    stopping = true;
    log.info({ reason }, 'worker stopping');
    const force = setTimeout(() => {
        log.error('worker shutdown timed out');
        flushLogs();
        process.exit(exitCode || 1);
    }, 60_000);
    force.unref();
    try {
        await scheduler?.stop(); // lets a running job finish (it runs in one transaction)
        await db.destroy();
    }
    finally {
        flushLogs();
        process.exit(exitCode);
    }
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('uncaughtException', (error) => {
    log.fatal({ err: error }, 'uncaught exception in worker');
    void shutdown('uncaughtException', 1);
});
process.on('unhandledRejection', (reason) => log.error({ err: reason }, 'unhandled rejection in worker'));
async function start() {
    if (env.JOBS_MODE === 'off') {
        log.warn('JOBS_MODE=off: scheduled jobs are disabled; worker exits');
        await db.destroy();
        flushLogs();
        return;
    }
    for (const warning of productionWarnings())
        log.warn({ warning }, 'production configuration warning');
    const database = await pingDatabase();
    if (!database.ok)
        log.error({ error: database.error }, 'database not reachable; jobs will retry on the next tick');
    scheduler = new Scheduler(env.JOBS_MODE);
    scheduler.start();
}
void start();
//# sourceMappingURL=worker.js.map