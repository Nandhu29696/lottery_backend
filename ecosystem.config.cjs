/**
 * PM2 process file (production).
 *
 *   npm run build
 *   node dist/db/migrate.js latest      # every release, BEFORE start / reload
 *   pm2 start ecosystem.config.cjs --env production
 *
 * Update: npm run build, node dist/db/migrate.js latest, pm2 reload chakra-api
 * (full checklist: CUTOVER_PLAN.md section 5). Skipping the migrate step breaks
 * any query on a new column (2026-12-14: Unknown column 'type_id', purchases 500).
 *
 * Capacity rule (PERF-06): API_INSTANCES × DB_POOL_MAX must stay below the
 * MySQL/MariaDB `max_connections` (minus connections used by the PHP admin
 * panel and maintenance), e.g. 4 × 20 = 80 < 151.
 */
module.exports = {
  apps: [
    {
      name: 'chakra-api',
      script: 'dist/server.js',
      exec_mode: 'cluster',
      instances: process.env.API_INSTANCES || 'max', // one per CPU core
      max_memory_restart: '512M',
      kill_timeout: 12000, // > graceful shutdown timeout in server.ts
      listen_timeout: 15000,
      merge_logs: true,
      env_production: { NODE_ENV: 'production' },
    },
    // Scheduled jobs run in ONE separate process, never in the cluster (src/worker.ts).
    // JOBS_MODE in .env: shadow (check the PHP cron, write nothing) until the switch-over, then live.
    {
      name: 'chakra-worker',
      script: 'dist/worker.js',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '256M',
      kill_timeout: 65000, // > the worker's 60 s wait for a running job
      env_production: { NODE_ENV: 'production' },
    },
  ],
};
