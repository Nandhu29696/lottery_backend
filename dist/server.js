import { createServer } from 'node:http';
import { env, productionWarnings } from './config/env.js';
import { createApp } from './app.js';
import { db, pingDatabase } from './db/knex.js';
import { logActivity } from './logging/activity.js';
import { flushLogs, logger } from './logging/logger.js';
import { closeRateLimitStore } from './middleware/rate-limit.js';
import { registry } from './observability/metrics.js';
let server;
let metricsServer;
let shuttingDown = false;
async function shutdown(reason, exitCode = 0) {
    if (shuttingDown)
        return;
    shuttingDown = true;
    logger.info({ reason }, 'shutting down');
    const forceExit = setTimeout(() => {
        logger.error('graceful shutdown timed out, forcing exit');
        flushLogs();
        process.exit(exitCode || 1);
    }, 10_000);
    forceExit.unref();
    try {
        if (server)
            await new Promise((resolve) => server.close(() => resolve()));
        metricsServer?.close();
        await closeRateLimitStore();
        await db.destroy();
        logger.info('shutdown complete');
    }
    catch (error) {
        logger.error({ err: error }, 'error during shutdown');
        exitCode = exitCode || 1;
    }
    finally {
        flushLogs();
        process.exit(exitCode);
    }
}
process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'uncaught exception');
    void shutdown('uncaughtException', 1);
});
process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'unhandled promise rejection');
});
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
async function start() {
    logger.info({
        node: process.version,
        env: env.NODE_ENV,
        timeZone: env.TZ,
        database: `${env.DB_USER}@${env.DB_HOST}:${env.DB_PORT}/${env.DB_NAME}`,
        logDir: env.LOG_DIR,
    }, `starting ${env.APP_NAME}`);
    for (const warning of productionWarnings())
        logger.warn({ warning }, 'production configuration warning');
    const database = await pingDatabase();
    if (database.ok)
        logger.info({ latencyMs: database.latencyMs }, 'database connected');
    else
        logger.error({ error: database.error }, 'database not reachable - API will report not_ready');
    server = createApp().listen(env.PORT, env.HOST, () => {
        logger.info({ pid: process.pid }, `listening on http://${env.HOST}:${env.PORT}`);
        logActivity({ action: 'system.start', actor: { type: 'system' }, details: { port: env.PORT, pid: process.pid } });
    });
    // Slow or stuck clients cannot hold sockets forever (PERF-08).
    server.requestTimeout = env.SERVER_REQUEST_TIMEOUT_MS;
    // Longer than nginx's upstream keep-alive so the proxy never reuses a closed socket.
    server.keepAliveTimeout = env.SERVER_KEEP_ALIVE_TIMEOUT_MS;
    server.headersTimeout = env.SERVER_KEEP_ALIVE_TIMEOUT_MS + 1000;
    // Per-process metrics port (complete numbers for a PM2 cluster; loopback only).
    if (env.METRICS_ENABLED && env.METRICS_PORT > 0) {
        const port = env.METRICS_PORT + Number(process.env.NODE_APP_INSTANCE ?? 0);
        metricsServer = createServer((_req, res) => {
            void registry.metrics().then((body) => {
                res.writeHead(200, { 'Content-Type': registry.contentType });
                res.end(body);
            });
        }).listen(port, '127.0.0.1', () => logger.info({ port }, 'metrics listening on 127.0.0.1'));
    }
}
start().catch((error) => {
    logger.fatal({ err: error }, 'failed to start');
    void shutdown('startup failure', 1);
});
//# sourceMappingURL=server.js.map