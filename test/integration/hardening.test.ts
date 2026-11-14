import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Phase 12: purchase / wallet rate limits, /metrics access and content, upload
 * response headers, production configuration warnings. Limits are tightened for
 * this file only, so the app is imported after the environment is adjusted.
 */
process.env.RATE_LIMIT_PURCHASE_MAX = '3';
process.env.RATE_LIMIT_WALLET_MAX = '2';
process.env.RATE_LIMIT_PROCESSES = '1';
process.env.METRICS_TOKEN = 'phase12-metrics-token-for-tests';

const { createApp } = await import('../../src/app.js');
const { env, productionWarnings } = await import('../../src/config/env.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');
const { issueTokens } = await import('../../src/modules/auth/tokens.service.js');

const app = createApp();
const database = await pingDatabase();
const L = env.LEGACY_PREFIX;
const BANNER = path.resolve(env.UPLOAD_ROOT, env.UPLOAD_DIR_BANNERS, 'phase12_header_test.png');

afterAll(async () => {
  rmSync(BANNER, { force: true });
  await db.destroy();
});

describe.skipIf(!database.ok)('hardening', () => {
  it('limits purchases per customer (v1 by token, legacy by user id), not per IP', async () => {
    const [a, b] = await Promise.all([
      issueTokens({ type: 'customer', id: 900001, role: 'customer' }),
      issueTokens({ type: 'customer', id: 900002, role: 'customer' }),
    ]);
    const order = (token: string) =>
      request(app).post('/api/v1/orders/digits').set('Authorization', `Bearer ${token}`).send({});
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await order(a.accessToken)).status);
    expect(statuses.slice(0, 3).every((s) => s !== 429)).toBe(true); // refused for other reasons (no body)
    expect(statuses[3]).toBe(429);
    const limited = await order(a.accessToken);
    expect(limited.body.error.code).toBe('PURCHASE_RATE_LIMITED');
    expect(limited.headers['retry-after']).toBeDefined();
    expect((await order(b.accessToken)).status).not.toBe(429); // another customer on the same IP

    // legacy: PHP-style body, HTTP 200, keyed by the user id the app sends
    const legacy = () =>
      request(app).post(`${L}/add_kubera_tickets`).type('form').send({ user_id: '900003', game_id: '0' });
    for (let i = 0; i < 3; i++) await legacy();
    const fourth = await legacy();
    expect(fourth.status).toBe(200);
    expect(fourth.body.message).toBe('Too many requests, please slow down');
  });

  it('limits deposit / withdrawal requests per customer', async () => {
    const { accessToken } = await issueTokens({ type: 'customer', id: 900004, role: 'customer' });
    const withdraw = () =>
      request(app).post('/api/v1/me/withdrawals').set('Authorization', `Bearer ${accessToken}`).send({});
    expect((await withdraw()).status).not.toBe(429);
    expect((await withdraw()).status).not.toBe(429);
    const third = await withdraw();
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('WALLET_RATE_LIMITED');
  });

  it('serves Prometheus metrics only with the token', async () => {
    expect((await request(app).get('/metrics')).status).toBe(404);
    expect(
      (await request(app).get('/metrics').set('Authorization', 'Bearer wrong-token-xxxxxxxxxxxxxxxxxx')).status,
    ).toBe(404);
    const res = await request(app).get('/metrics').set('Authorization', `Bearer ${env.METRICS_TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    // route templates, not raw URLs
    expect(res.text).toMatch(/chakra_http_requests_total\{[^}]*route="\/api\/v1\/orders\/digits"[^}]*\}/);
    expect(res.text).toMatch(/chakra_rate_limited_total\{[^}]*limiter="purchase"[^}]*\} \d+/);
    expect(res.text).toMatch(/chakra_db_pool_connections\{[^}]*state="used"/);
    expect(res.text).toContain('process_cpu_user_seconds_total');
  });

  it('serves uploaded files as inert data (sandbox CSP, nosniff)', async () => {
    mkdirSync(path.dirname(BANNER), { recursive: true });
    writeFileSync(BANNER, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const res = await request(app).get(`/uploads/${env.UPLOAD_DIR_BANNERS}/phase12_header_test.png`);
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toContain('sandbox');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    // payment proofs are still not public
    expect((await request(app).get(`/uploads/${env.UPLOAD_DIR_PAYMENT_PROOFS}/x.jpg`)).status).toBe(404);
  });

  it('adds no production warnings outside production', () => {
    expect(productionWarnings()).toEqual([]);
  });
});
