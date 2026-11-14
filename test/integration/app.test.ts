import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { incrementColumn, lockById, withTransaction } from '../../src/db/transaction.js';

const app = createApp();
const database = await pingDatabase();

afterAll(async () => {
  await db.destroy();
});

describe('HTTP foundation', () => {
  it('GET /health returns ok and a request id', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('echoes a client-supplied request id', async () => {
    const res = await request(app).get('/health').set('X-Request-Id', 'trace-123');
    expect(res.headers['x-request-id']).toBe('trace-123');
  });

  it('returns the error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND', requestId: expect.any(String) } });
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app).post('/api/v1/x').set('content-type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('serves the OpenAPI document', async () => {
    const res = await request(app).get('/docs/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(Object.keys(res.body.paths)).toContain('/health');
  });
});

describe.skipIf(!database.ok)('database (local copy of the dump)', () => {
  it('GET /ready reports the database as reachable', async () => {
    const res = await request(app).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body.database.ok).toBe(true);
  });

  it('uses IST and the lenient production sql_mode on every connection', async () => {
    const [rows] = await db.raw('SELECT @@session.time_zone AS tz, @@session.sql_mode AS mode');
    expect(rows[0].tz).toBe('+05:30');
    expect(rows[0].mode).not.toContain('ONLY_FULL_GROUP_BY');
    expect(rows[0].mode).not.toContain('STRICT_TRANS_TABLES');
  });

  it('reads legacy data with exact money strings and zero dates', async () => {
    const banner = await db('banners').select('created_at').where('id', 3).first();
    expect(banner?.created_at).toBe('0000-00-00 00:00:00');
    const user = await db('users').select('wallet').whereNotNull('wallet').first();
    expect(typeof user?.wallet).toBe('string');
  });

  it('locks a row and increments a VARCHAR money column in place, then rolls back', async () => {
    const before = await db('admin').select('Earned_amount').where('id', 1).first();
    const rollback = new Error('rollback test');
    await expect(
      withTransaction(async (trx) => {
        const admin = await lockById<{ Earned_amount: string }>(trx, 'admin', 1, ['Earned_amount']);
        expect(admin).toBeDefined();
        await incrementColumn(trx, 'admin', { id: 1 }, 'Earned_amount', '13.50');
        const after = await trx('admin').select('Earned_amount').where('id', 1).first();
        expect(Number(after?.Earned_amount)).toBeCloseTo(Number(admin?.Earned_amount ?? 0) + 13.5);
        throw rollback; // never leave test changes in the database
      }),
    ).rejects.toBe(rollback);
    const unchanged = await db('admin').select('Earned_amount').where('id', 1).first();
    expect(unchanged).toEqual(before);
  });
});
