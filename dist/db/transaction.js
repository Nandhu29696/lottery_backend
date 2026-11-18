import { AsyncLocalStorage } from 'node:async_hooks';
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
export function isRetryableDbError(error) {
    return RETRYABLE_ERRORS.has(error?.code ?? '');
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const firstStatement = new AsyncLocalStorage();
export function withFirstStatement(step, work) {
    return firstStatement.run(step, work);
}
/**
 * Runs `work` inside a transaction; commits on success, rolls back on error.
 * The whole function is re-run on deadlock / lock-wait timeout, so `work`
 * must not have side effects outside the transaction (no SMS, no file writes).
 */
export async function withTransaction(work, options = {}) {
    const retries = options.retries ?? env.DB_TX_MAX_RETRIES;
    const knex = options.knex ?? db;
    for (let attempt = 0;; attempt++) {
        try {
            const step = firstStatement.getStore();
            const pending = step && !step.committed ? step : undefined;
            const result = await knex.transaction(async (trx) => {
                if (pending)
                    await pending.run(trx);
                return work(trx);
            });
            if (pending)
                pending.committed = true;
            return result;
        }
        catch (error) {
            if (!isRetryableDbError(error) || attempt >= retries)
                throw error;
            const delay = 20 * 2 ** attempt + Math.floor(Math.random() * 30);
            logger.warn({
                label: options.label,
                attempt: attempt + 1,
                retries,
                delayMs: delay,
                code: error.code,
            }, 'transaction conflict, retrying');
            await sleep(delay);
        }
    }
}
/** SELECT ... FOR UPDATE on one row; returns undefined when it does not exist. */
export async function lockById(trx, table, id, columns = ['*']) {
    return (await trx(table).select(columns).where('id', id).forUpdate().first());
}
/**
 * In-place arithmetic update: `SET column = column + amount`.
 * Works for DECIMAL and for legacy VARCHAR money columns (MySQL casts the value).
 * `amount` should be a decimal string (e.g. Money.toFixed(2)) to avoid float rounding.
 */
export async function incrementColumn(trx, table, where, column, amount) {
    return trx(table)
        .where(where)
        .update({ [column]: trx.raw('?? + ?', [column, amount]) });
}
//# sourceMappingURL=transaction.js.map