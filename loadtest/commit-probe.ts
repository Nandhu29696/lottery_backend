/**
 * How many commits per second can the database do on ONE row? Every purchase adds
 * to admin.Earned_amount (as PHP does), so purchases per second can never exceed
 * this number (plan PERF-01 / PERF-02). Run it on the production database server's
 * MariaDB before go-live. It only touches one temporary row in api_idempotency_keys.
 *
 *   npx tsx loadtest/commit-probe.ts
 */
import { db } from '../src/db/knex.js';

const key = { idem_key: 'commit-probe', subject_type: 'probe', subject_id: '0', endpoint: 'probe' };
await db('api_idempotency_keys').where(key).delete();
await db('api_idempotency_keys').insert({
  ...key,
  request_hash: 'x',
  expires_at: '2000-01-01 00:00:00',
  response_status: 0,
});

async function measure(parallel: number) {
  const latencies: number[] = [];
  const started = performance.now();
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let i = 0; i < Math.ceil(120 / parallel); i++) {
        const t = performance.now();
        await db.transaction(async (trx) => {
          await trx('api_idempotency_keys').where(key).increment('response_status', 1);
        });
        latencies.push(performance.now() - t);
      }
    }),
  );
  latencies.sort((a, b) => a - b);
  return {
    parallel,
    commitsPerSecond: Math.round(latencies.length / ((performance.now() - started) / 1000)),
    p50ms: Number(latencies[Math.floor(latencies.length / 2)]!.toFixed(1)),
  };
}

const [[settings]] = (await db.raw(
  'SELECT @@version AS version, @@log_bin AS log_bin, @@sync_binlog AS sync_binlog, @@innodb_flush_log_at_trx_commit AS flush_log',
)) as [Record<string, unknown>[]];
console.log({ settings, oneRow: [await measure(1), await measure(8)] });
console.log('Purchase target for the 3000-user rush: ≥ 150 commits/s on one row (p50 ≤ ~6 ms).');
await db('api_idempotency_keys').where(key).delete();
await db.destroy();
