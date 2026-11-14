import { AsyncLocalStorage } from 'node:async_hooks';
import type { Knex } from 'knex';
import { env } from '../config/env.js';
import { logger } from '../logging/logger.js';
import { db } from './knex.js';

/**
 * Concurrency rules for every write path (see plan §2.6, PERF-01..05):
 *  1. All writes for one business action run in ONE transaction (withTransaction).
 *  2. Lock only the rows you change, as late as possible (lockById).
 *  3. Shared counters are updated in place, never read-then-write (incrementColumn),
 *     and as the LAST statement so the lock is held for ~1 ms.
 *  4. Deadlocks / lock-wait timeouts are retried automatically.
 */

const RETRYABLE_ERRORS = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);

export function isRetryableDbError(error: unknown): boolean {
  return RETRYABLE_ERRORS.has((error as { code?: string })?.code ?? '');
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface TransactionOptions {
  /** Retries after the first attempt (default DB_TX_MAX_RETRIES). */
  retries?: number;
  /** Name used in logs, e.g. "ticket.purchase.digits". */
  label?: string;
  /** Knex instance (injectable for tests). */
  knex?: Pick<Knex, 'transaction'>;
}

/**
 * A step that must run as the FIRST statement of the next transaction opened in
 * this async context (used by withIdempotency: the key is inserted inside the
 * business transaction, so key + purchase commit together without holding a
 * second pool connection). Re-run on every retry; cleared once a transaction commits.
 */
export interface FirstStatement {
  run(trx: Knex.Transaction): Promise<void>;
  committed: boolean;
}
const firstStatement = new AsyncLocalStorage<FirstStatement>();

export function withFirstStatement<T>(step: FirstStatement, work: () => Promise<T>): Promise<T> {
  return firstStatement.run(step, work);
}

/**
 * Runs `work` inside a transaction; commits on success, rolls back on error.
 * The whole function is re-run on deadlock / lock-wait timeout, so `work`
 * must not have side effects outside the transaction (no SMS, no file writes).
 */
export async function withTransaction<T>(
  work: (trx: Knex.Transaction) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const retries = options.retries ?? env.DB_TX_MAX_RETRIES;
  const knex = options.knex ?? db;

  for (let attempt = 0; ; attempt++) {
    try {
      const step = firstStatement.getStore();
      const pending = step && !step.committed ? step : undefined;
      const result = await knex.transaction(async (trx) => {
        if (pending) await pending.run(trx);
        return work(trx);
      });
      if (pending) pending.committed = true;
      return result;
    } catch (error) {
      if (!isRetryableDbError(error) || attempt >= retries) throw error;
      const delay = 20 * 2 ** attempt + Math.floor(Math.random() * 30);
      logger.warn(
        {
          label: options.label,
          attempt: attempt + 1,
          retries,
          delayMs: delay,
          code: (error as { code?: string }).code,
        },
        'transaction conflict, retrying',
      );
      await sleep(delay);
    }
  }
}

/** SELECT ... FOR UPDATE on one row; returns undefined when it does not exist. */
export async function lockById<T extends object>(
  trx: Knex.Transaction,
  table: string,
  id: string | number,
  columns: string[] = ['*'],
): Promise<T | undefined> {
  return (await trx(table).select(columns).where('id', id).forUpdate().first()) as T | undefined;
}

/**
 * In-place arithmetic update: `SET column = column + amount`.
 * Works for DECIMAL and for legacy VARCHAR money columns (MySQL casts the value).
 * `amount` should be a decimal string (e.g. Money.toFixed(2)) to avoid float rounding.
 */
export async function incrementColumn(
  trx: Knex.Transaction | Knex,
  table: string,
  where: Record<string, unknown>,
  column: string,
  amount: string | number,
): Promise<number> {
  return trx(table)
    .where(where)
    .update({ [column]: trx.raw('?? + ?', [column, amount]) });
}
