import type { Knex } from 'knex';
import { describe, expect, it } from 'vitest';
import { isRetryableDbError, withTransaction } from '../../src/db/transaction.js';

const dbError = (code: string) => Object.assign(new Error(code), { code });

/** Fake knex whose transaction() fails `failures` times with `code`, then runs the work. */
function fakeKnex(failures: number, code: string) {
  let attempts = 0;
  const knex = {
    transaction: async (work: (trx: Knex.Transaction) => Promise<unknown>) => {
      attempts++;
      if (attempts <= failures) throw dbError(code);
      return work({} as Knex.Transaction);
    },
  } as unknown as Pick<Knex, 'transaction'>;
  return { knex, attempts: () => attempts };
}

describe('withTransaction', () => {
  it('retries deadlocks and then succeeds', async () => {
    const fake = fakeKnex(2, 'ER_LOCK_DEADLOCK');
    await expect(withTransaction(async () => 'done', { knex: fake.knex, retries: 3 })).resolves.toBe('done');
    expect(fake.attempts()).toBe(3);
  });

  it('retries lock-wait timeouts', async () => {
    const fake = fakeKnex(1, 'ER_LOCK_WAIT_TIMEOUT');
    await expect(withTransaction(async () => 'ok', { knex: fake.knex })).resolves.toBe('ok');
    expect(fake.attempts()).toBe(2);
  });

  it('gives up after the retry limit', async () => {
    const fake = fakeKnex(10, 'ER_LOCK_DEADLOCK');
    await expect(withTransaction(async () => 'never', { knex: fake.knex, retries: 2 })).rejects.toMatchObject({
      code: 'ER_LOCK_DEADLOCK',
    });
    expect(fake.attempts()).toBe(3);
  });

  it('never retries non-conflict errors (e.g. duplicate key)', async () => {
    const fake = fakeKnex(1, 'ER_DUP_ENTRY');
    await expect(withTransaction(async () => 'x', { knex: fake.knex })).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
    expect(fake.attempts()).toBe(1);
  });

  it('classifies retryable errors', () => {
    expect(isRetryableDbError(dbError('ER_LOCK_DEADLOCK'))).toBe(true);
    expect(isRetryableDbError(dbError('ER_PARSE_ERROR'))).toBe(false);
    expect(isRetryableDbError(undefined)).toBe(false);
  });
});
