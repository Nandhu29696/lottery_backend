import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Resend cooldown and rate limits. These override the relaxed test settings,
 * so the app is imported only after the environment is adjusted.
 */
process.env.OTP_RESEND_COOLDOWN_SECONDS = '60';
process.env.RATE_LIMIT_LOGIN_MAX = '3';

const { createApp } = await import('../../src/app.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');
const { env } = await import('../../src/config/env.js');

const app = createApp();
const database = await pingDatabase();
const MOBILE = '8610128843'; // existing customer 13 (auth.test.ts uses 12, catalogue uses 9 and 26)

afterAll(async () => {
  await db('api_otp_codes').where('mobile', MOBILE).delete();
  await db.destroy();
});

describe.skipIf(!database.ok)('auth limits', () => {
  it('enforces the OTP resend cooldown on v1 and legacy routes', async () => {
    await db('api_otp_codes').where('mobile', MOBILE).delete();
    const first = await request(app).post('/api/v1/auth/customer/otp').send({ mobile: MOBILE });
    expect(first.status).toBe(200);

    const second = await request(app).post('/api/v1/auth/customer/otp').send({ mobile: MOBILE });
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('OTP_COOLDOWN');
    expect(Number(second.headers['retry-after'])).toBeGreaterThan(0);

    // Legacy clients get the PHP-style failure body with HTTP 200.
    const legacy = await request(app).post(`${env.LEGACY_PREFIX}/login`).type('form').send({ mobile_number: MOBILE });
    expect(legacy.status).toBe(200);
    expect(legacy.body).toMatchObject({ status: '0', message: expect.stringContaining('Please wait') });
  });

  it('rate-limits verification attempts per IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await request(app).post('/api/v1/auth/staff/login').send({ username: 'nobody', password: 'x' });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses.slice(3)).toEqual([429, 429]);
  });
});
