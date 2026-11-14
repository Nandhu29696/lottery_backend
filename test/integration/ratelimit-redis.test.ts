import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * RATE_LIMIT_STORE=redis with Redis unreachable: the limiter must fail open —
 * requests are served at once (no hang, no 500), the outage is only logged.
 * Port 6399 has nothing listening.
 */
process.env.RATE_LIMIT_STORE = 'redis';
process.env.REDIS_URL = 'redis://127.0.0.1:6399';

const { createApp } = await import('../../src/app.js');
const { closeRateLimitStore } = await import('../../src/middleware/rate-limit.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');

const app = createApp();
const database = await pingDatabase();

afterAll(async () => {
  await closeRateLimitStore();
  await db.destroy();
});

describe.skipIf(!database.ok)('rate limits with Redis down', () => {
  it('lets requests through quickly when Redis cannot be reached', async () => {
    const started = Date.now();
    const responses = await Promise.all(Array.from({ length: 5 }, () => request(app).get('/api/v1/categories')));
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
