import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { requireRole } from '../../src/middleware/auth.js';
import { maskMobile } from '../../src/modules/auth/auth.service.js';
import { generateCode, STATIC_OTP } from '../../src/modules/auth/otp.service.js';
import { verifyBcrypt, verifyMd5 } from '../../src/modules/auth/passwords.js';
import { durationToSeconds } from '../../src/modules/auth/tokens.service.js';

describe('auth helpers', () => {
  it('parses token durations', () => {
    expect(durationToSeconds('15m')).toBe(900);
    expect(durationToSeconds('30d')).toBe(2_592_000);
    expect(() => durationToSeconds('15 minutes')).toThrow();
  });

  it('verifies legacy MD5 admin passwords', () => {
    const stored = createHash('md5').update('Secret@123').digest('hex');
    expect(verifyMd5('Secret@123', stored)).toBe(true);
    expect(verifyMd5('Secret@123', stored.toUpperCase())).toBe(true);
    expect(verifyMd5('wrong', stored)).toBe(false);
  });

  it('verifies PHP password_hash() bcrypt hashes with the $2y$ prefix', async () => {
    const php = bcrypt.hashSync('agent-pass', 4).replace(/^\$2b\$/, '$2y$');
    expect(php.startsWith('$2y$')).toBe(true);
    expect(await verifyBcrypt('agent-pass', php)).toBe(true);
    expect(await verifyBcrypt('nope', php)).toBe(false);
    expect(await verifyBcrypt('agent-pass', 'not-a-hash')).toBe(false);
  });

  it('uses the static OTP 000000', () => {
    expect(STATIC_OTP).toBe('000000');
    for (let i = 0; i < 500; i++) expect(generateCode(6)).toBe(STATIC_OTP);
  });

  it('masks mobile numbers', () => {
    expect(maskMobile('9876543210')).toBe('******3210');
  });

  it('requireRole allows listed roles and rejects others', () => {
    const run = (role?: string) => {
      let result: unknown = 'not-called';
      const req = { principal: role ? { type: 'admin', id: 1, role } : undefined } as unknown as Request;
      requireRole('admin', 'super_admin')(
        req,
        {} as Response,
        ((error?: unknown) => {
          result = error ?? 'ok';
        }) as NextFunction,
      );
      return result;
    };
    expect(run('super_admin')).toBe('ok');
    expect(run('agent')).toMatchObject({ statusCode: 403 });
    expect(run()).toMatchObject({ statusCode: 401 });
  });
});
