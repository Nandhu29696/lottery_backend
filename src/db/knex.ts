import { registerPoolReader } from '../observability/metrics.js';
import knexFactory, { type Knex } from 'knex';
import { env } from '../config/env.js';
import { loggers } from '../logging/logger.js';
import { SENSITIVE_SQL_PATTERN } from '../logging/redact.js';

/**
 * The single database connection pool (schema: docs/DATABASE.md).
 * Legacy tables are used as-is; only `api_*` tables are managed by migrations.
 */
export const db: Knex = knexFactory({
  client: 'mysql2',
  connection: {
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    charset: env.DB_CHARSET,
    timezone: env.DB_TIMEZONE,
    dateStrings: env.DB_DATE_STRINGS,
    decimalNumbers: !env.DB_DECIMAL_AS_STRING,
    supportBigNumbers: true,
    bigNumberStrings: true,
    connectTimeout: env.DB_CONNECT_TIMEOUT_MS,
    ...(env.DB_SSL ? { ssl: { rejectUnauthorized: true } } : {}),
  },
  // A request waits at most DB_ACQUIRE_TIMEOUT_MS for a free connection, then
  // fails fast with 503 + Retry-After instead of hanging (PERF-07).
  acquireConnectionTimeout: env.DB_ACQUIRE_TIMEOUT_MS,
  pool: {
    min: env.DB_POOL_MIN,
    max: env.DB_POOL_MAX,
    // Match the PHP app on every connection:
    //  - time zone IST so NOW()/CURRENT_TIMESTAMP agree with PHP date()
    //  - lenient sql_mode: legacy queries rely on non-strict inserts and loose GROUP BY
    afterCreate(
      connection: { query: (sql: string, values: unknown[], cb: (err: Error | null) => void) => void },
      done: (err: Error | null, conn: unknown) => void,
    ) {
      connection.query('SET time_zone = ?, sql_mode = ?', [env.DB_TIMEZONE, env.DB_SQL_MODE], (err) =>
        done(err, connection),
      );
    },
  },
  migrations: { tableName: env.DB_MIGRATIONS_TABLE },
  // Knex's own warnings/deprecations go to the sql channel instead of console.
  log: {
    warn: (message: unknown) => loggers.sql.warn({ knex: message }, 'knex warning'),
    error: (message: unknown) => loggers.sql.error({ knex: message }, 'knex error'),
    deprecate: (method: string, alternative: string) => loggers.sql.warn({ method, alternative }, 'knex deprecation'),
    debug: (message: unknown) => loggers.sql.debug({ knex: message }, 'knex debug'),
  },
});

// ---------------------------------------------------------------------------
// SQL query logging
// ---------------------------------------------------------------------------

interface QueryEvent {
  __knexQueryUid: string;
  __knexTxId?: string;
  sql: string;
  bindings?: readonly unknown[];
  method?: string;
}

const MAX_SQL_CHARS = 4000;
const MAX_BINDING_CHARS = 200;
const pending = new Map<string, bigint>();

function safeBindings(query: QueryEvent): unknown {
  if (!env.LOG_SQL_BINDINGS || !query.bindings?.length) return undefined;
  if (SENSITIVE_SQL_PATTERN.test(query.sql)) return `[REDACTED ${query.bindings.length} bindings]`;
  return query.bindings.map((value) =>
    typeof value === 'string' && value.length > MAX_BINDING_CHARS ? `${value.slice(0, MAX_BINDING_CHARS)}…` : value,
  );
}

function describe(query: QueryEvent) {
  return {
    queryId: query.__knexQueryUid,
    txId: query.__knexTxId,
    method: query.method,
    sql: query.sql.length > MAX_SQL_CHARS ? `${query.sql.slice(0, MAX_SQL_CHARS)}…` : query.sql,
    bindings: safeBindings(query),
  };
}

function elapsedMs(query: QueryEvent): number | undefined {
  const started = pending.get(query.__knexQueryUid);
  pending.delete(query.__knexQueryUid);
  return started === undefined ? undefined : Math.round(Number(process.hrtime.bigint() - started) / 1e4) / 100;
}

function rowCount(response: unknown): number | undefined {
  // db.raw() resolves to mysql2's [rows, fields] pair; builder queries resolve to rows.
  if (
    Array.isArray(response) &&
    response.length === 2 &&
    Array.isArray(response[1]) &&
    response[1].length > 0 &&
    typeof response[1][0] === 'object' &&
    response[1][0] !== null &&
    'columnType' in response[1][0]
  ) {
    return rowCount(response[0]);
  }
  if (Array.isArray(response)) return response.length;
  if (response && typeof response === 'object' && 'affectedRows' in response) {
    return Number((response as { affectedRows: number }).affectedRows);
  }
  return undefined;
}

if (env.LOG_SQL_ENABLED) {
  db.on('query', (query: QueryEvent) => {
    pending.set(query.__knexQueryUid, process.hrtime.bigint());
  });

  db.on('query-response', (response: unknown, query: QueryEvent) => {
    const durationMs = elapsedMs(query);
    const entry = { ...describe(query), durationMs, rows: rowCount(response) };
    if (durationMs !== undefined && durationMs >= env.LOG_SQL_SLOW_MS) {
      loggers.sql.warn({ ...entry, slow: true }, `slow query ${durationMs}ms`);
    } else {
      loggers.sql.debug(entry, `query ${durationMs ?? '?'}ms`);
    }
  });

  db.on('query-error', (error: Error, query: QueryEvent) => {
    loggers.sql.error({ ...describe(query), durationMs: elapsedMs(query), err: error }, 'query failed');
  });
}

/** Lightweight connectivity check used by /ready and at startup. */
export async function pingDatabase(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const started = process.hrtime.bigint();
  try {
    await db.raw('SELECT 1 AS ok');
    return { ok: true, latencyMs: Number(process.hrtime.bigint() - started) / 1e6 };
  } catch (error) {
    return { ok: false, latencyMs: Number(process.hrtime.bigint() - started) / 1e6, error: (error as Error).message };
  }
}

// Pool numbers for /metrics (tarn pool behind knex).
registerPoolReader(() => {
  const pool = (db.client as { pool?: { numUsed(): number; numFree(): number; numPendingAcquires(): number } }).pool;
  return pool
    ? { used: pool.numUsed(), free: pool.numFree(), pending: pool.numPendingAcquires() }
    : { used: 0, free: 0, pending: 0 };
});
