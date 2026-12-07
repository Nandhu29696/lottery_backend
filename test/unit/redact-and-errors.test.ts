import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../../src/common/errors.js';
import { redact, redactAndTruncate } from '../../src/logging/redact.js';
import { toAppError } from '../../src/middleware/error-handler.js';

describe('redact', () => {
  it('hides secrets and partially masks contact details', () => {
    expect(
      redact({ mobile_number: '9876543210', otp: '123456', password: 'x', nested: { accountNo: '50200076536261' } }),
    ).toEqual({
      mobile_number: '******3210',
      otp: '[REDACTED]',
      password: '[REDACTED]',
      nested: { accountNo: '[REDACTED]' },
    });
  });

  it('hides every field whose name contains password, token or secret', () => {
    expect(
      redact({
        currentPassword: 'old-one-1',
        newPassword: 'new-one-2',
        password_hash: '$2b$10$abc',
        generatedPassword: 'Gen-3',
        resetToken: 'tok',
        clientSecret: 'sec',
        mustChangePassword: true,
        tokenExpiresIn: undefined,
        username: 'e2e_manager',
      }),
    ).toEqual({
      currentPassword: '[REDACTED]',
      newPassword: '[REDACTED]',
      password_hash: '[REDACTED]',
      generatedPassword: '[REDACTED]',
      resetToken: '[REDACTED]',
      clientSecret: '[REDACTED]',
      mustChangePassword: true,
      tokenExpiresIn: undefined,
      username: 'e2e_manager',
    });
  });

  it('truncates large payloads', () => {
    const out = redactAndTruncate({ text: 'a'.repeat(500) }, 50) as string;
    expect(out).toContain('[truncated');
  });
});

describe('toAppError', () => {
  it('maps pool exhaustion and DB outages to 503 with Retry-After', () => {
    const timeout = Object.assign(new Error('Knex: Timeout acquiring a connection'), { name: 'KnexTimeoutError' });
    expect(toAppError(timeout)).toMatchObject({ statusCode: 503, code: 'SERVICE_BUSY', retryAfterSeconds: 1 });
    expect(toAppError(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })).statusCode).toBe(503);
    expect(toAppError(Object.assign(new Error('too many'), { code: 'ER_CON_COUNT_ERROR' })).statusCode).toBe(503);
  });

  it('maps lock conflicts that exhausted retries to 503', () => {
    expect(toAppError(Object.assign(new Error('deadlock'), { code: 'ER_LOCK_DEADLOCK' })).statusCode).toBe(503);
  });

  it('maps validation errors to 422 with details', () => {
    const result = z.object({ amount: z.number() }).safeParse({ amount: 'x' });
    const error = toAppError(result.error);
    expect(error.statusCode).toBe(422);
    expect(error.details).toEqual([{ path: 'amount', message: expect.any(String) }]);
  });

  it('keeps AppErrors and turns unknown errors into 500', () => {
    const known = new AppError(409, 'INSUFFICIENT_BALANCE', 'Insufficient wallet balance');
    expect(toAppError(known)).toBe(known);
    expect(toAppError(new Error('boom')).statusCode).toBe(500);
  });
});
