import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import { AppError } from '../../common/errors.js';
import { currentDateTime, dateTimeIn } from '../../common/time.js';
import { env } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { withFirstStatement } from '../../db/transaction.js';

/**
 * Idempotency for money-moving v1 endpoints (PERF-05). The client sends an
 * `Idempotency-Key` header (UUID per user action). A retry with the same key and
 * body returns the stored response instead of charging twice.
 *
 *   - first request          -> row inserted as "processing", work runs, response stored
 *   - retry after success    -> stored response replayed (same status and body)
 *   - retry while running    -> 409 IDEMPOTENCY_IN_PROGRESS
 *   - same key, other body   -> 422 IDEMPOTENCY_KEY_REUSED
 *   - work failed            -> row removed, so the client may retry with the same key
 */

export interface IdempotentResult<T> {
  status: number;
  body: T;
  replayed: boolean;
}

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

export function requestHash(body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(body ?? null))
    .digest('hex');
}

export async function withIdempotency<T>(
  scope: { subjectType: string; subjectId: number | string; endpoint: string },
  key: string | undefined,
  body: unknown,
  work: () => Promise<{ status: number; body: T }>,
): Promise<IdempotentResult<T>> {
  if (!key) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required');
  if (!KEY_PATTERN.test(key)) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_INVALID', 'Idempotency-Key must be 8-100 characters [A-Za-z0-9_-]');
  }

  const identity = {
    idem_key: key,
    subject_type: scope.subjectType,
    subject_id: String(scope.subjectId),
    endpoint: scope.endpoint,
  };
  const hash = requestHash(body);

  const replay = (existing: {
    request_hash: string;
    status: string;
    response_status: number;
    response_body: string;
  }): IdempotentResult<T> => {
    if (existing.request_hash !== hash) {
      throw new AppError(
        422,
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different request',
      );
    }
    if (existing.status !== 'completed') {
      throw new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'The same request is still being processed', undefined, 1);
    }
    return { status: existing.response_status, body: JSON.parse(existing.response_body) as T, replayed: true };
  };

  // Retry of a finished request: replay without touching anything else.
  const existing = await db('api_idempotency_keys').where(identity).first();
  if (existing) return replay(existing);

  /*
   * The key is inserted as the FIRST statement of the business transaction that
   * work() opens (withFirstStatement): key + purchase commit together, and no extra
   * pool connection is held while work() reads prices and draws. A parallel request
   * with the same key waits on the key's unique index until that commit, then gets
   * IDEMPOTENCY_IN_PROGRESS (or the replay once the response is stored). If the
   * business transaction fails, the key rolls back with it and is free again.
   */
  const step = {
    committed: false,
    async run(trx: Knex.Transaction) {
      try {
        await trx('api_idempotency_keys').insert({
          ...identity,
          request_hash: hash,
          status: 'processing',
          created_at: currentDateTime(),
          expires_at: dateTimeIn(env.IDEMPOTENCY_TTL_HOURS * 3600),
        });
      } catch (error) {
        if ((error as { code?: string }).code !== 'ER_DUP_ENTRY') throw error;
        throw new DuplicateKey();
      }
    },
  };

  let result: { status: number; body: T };
  try {
    result = await withFirstStatement(step, work);
  } catch (error) {
    if (error instanceof DuplicateKey) {
      const other = await db('api_idempotency_keys').where(identity).first();
      if (!other)
        throw new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'The same request is still being processed', undefined, 1);
      return replay(other);
    }
    // The key committed with an earlier step but the request still failed afterwards: free it.
    if (step.committed) await db('api_idempotency_keys').where(identity).delete();
    throw error;
  }
  if (step.committed) {
    await db('api_idempotency_keys')
      .where(identity)
      .update({ status: 'completed', response_status: result.status, response_body: JSON.stringify(result.body) });
  } else {
    // work() finished without opening a transaction: store the key and response in one statement.
    await db('api_idempotency_keys')
      .insert({
        ...identity,
        request_hash: hash,
        status: 'completed',
        response_status: result.status,
        response_body: JSON.stringify(result.body),
        created_at: currentDateTime(),
        expires_at: dateTimeIn(env.IDEMPOTENCY_TTL_HOURS * 3600),
      })
      .catch((error: { code?: string }) => {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
      });
  }
  return { ...result, replayed: false };
}

class DuplicateKey extends Error {}
