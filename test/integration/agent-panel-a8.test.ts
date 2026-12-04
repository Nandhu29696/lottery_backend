import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { ADMIN_ROUTE_POLICIES } from '../../src/modules/access/policy.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Phase A8 — agent panel. Read-only: checks that an agent reaches no admin route,
 * that admins and staff do not reach the agent routes, and that every agent list
 * holds the signed-in agent's own data only.
 */

const app = createApp();
const database = await pingDatabase();

const t = { agent: '', otherAgent: '', superAdmin: '', manager: '' };
let agentId = 0;
let otherAgentId = 0;

const call = (method: string, url: string, token: string) =>
  (request(app) as unknown as Record<string, (u: string) => request.Test>)[method.toLowerCase()]!(`/api/v1${url}`).set(
    'Authorization',
    `Bearer ${token}`,
  );

describe.skipIf(!database.ok)('Phase A8: agent panel', () => {
  beforeAll(async () => {
    // the agent with the most customers, and another one, so the "own data only" checks mean something
    const rows = (await db('users')
      .join('agents', 'agents.id', 'users.agent_id')
      .groupBy('users.agent_id')
      .orderByRaw('count(*) desc')
      .select('users.agent_id as id')
      .limit(2)) as { id: number }[];
    agentId = rows[0]?.id ?? 12;
    otherAgentId = rows[1]?.id ?? 0;
    t.agent = (await issueTokens({ type: 'agent', id: agentId, role: 'agent' })).accessToken;
    if (otherAgentId)
      t.otherAgent = (await issueTokens({ type: 'agent', id: otherAgentId, role: 'agent' })).accessToken;
    t.superAdmin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    t.manager = (await issueTokens({ type: 'admin', id: 2, role: 'admin' })).accessToken;
  });

  it('refuses an agent on every admin route (403 before any work)', async () => {
    // read-only region and area lists are public by design (shop registration, 2026-11-28)
    const publicReads = new Set([
      'GET /admin/shop-regions',
      'GET /admin/shop-regions/:id',
      'GET /admin/shop-areas',
      'GET /admin/shop-areas/:id',
    ]);
    const refused: string[] = [];
    for (const policy of ADMIN_ROUTE_POLICIES.filter((x) => !publicReads.has(`${x.method} ${x.path}`))) {
      const url = policy.path.replace(/:[A-Za-z]+/g, '1');
      const res = await call(policy.method, url, t.agent).send({});
      if (res.status !== 403) refused.push(`${policy.method} ${url} → ${res.status}`);
    }
    expect(refused).toEqual([]);
  });

  it('refuses admins and staff on the agent routes', async () => {
    for (const token of [t.superAdmin, t.manager]) {
      for (const url of [
        '/agent/users',
        '/agent/transactions',
        '/agent/price-tables',
        '/agent/kubera-prices',
        '/agent/commissions',
        '/agent/commission-report',
        '/agent/payouts',
        '/agent/dashboard',
      ]) {
        expect((await call('GET', url, token)).status, url).toBe(403);
      }
    }
  });

  it('lists only the agent’s own customers and their transactions', async () => {
    const users = await call('GET', '/agent/users?limit=100', t.agent);
    expect(users.status).toBe(200);
    expect(users.body.data.length).toBeGreaterThan(0);
    expect(users.body.data.every((u: { agentId: number }) => u.agentId === agentId)).toBe(true);

    const own = new Set((await db('users').where('agent_id', agentId).pluck('id')) as number[]);
    const tx = await call('GET', '/agent/transactions?limit=100&from=2000-01-01', t.agent);
    expect(tx.status).toBe(200);
    expect(tx.body.data.every((row: { userId: number }) => own.has(row.userId))).toBe(true);
  });

  it('shows the agent’s own prices, rules and payouts only', async () => {
    const tables = await call('GET', '/agent/price-tables', t.agent);
    expect(tables.status).toBe(200);
    expect(tables.body.data.every((p: { agentId: number }) => p.agentId === agentId)).toBe(true);

    const kubera = await call('GET', '/agent/kubera-prices', t.agent);
    expect(kubera.status).toBe(200);
    expect(kubera.body.data.every((p: { agentId: number }) => p.agentId === agentId)).toBe(true);

    expect((await call('GET', '/agent/commissions', t.agent)).status).toBe(200);
    expect((await call('GET', '/agent/commission-report?kind=kubera', t.agent)).status).toBe(200);

    const payouts = await call('GET', '/agent/payouts?from=2000-01-01', t.agent);
    expect(payouts.status).toBe(200);
    const paid = payouts.body.data.payouts as { agentId: number }[];
    expect(paid.every((p) => p.agentId === agentId)).toBe(true);
  });

  it('cannot open or change another agent’s price table', async () => {
    if (!otherAgentId) return;
    const theirs = await call('GET', '/agent/price-tables', t.otherAgent);
    const table = (theirs.body.data as { id: number }[])[0];
    if (!table) return;
    expect((await call('GET', `/agent/price-tables/${table.id}`, t.agent)).status).toBe(404);
    // validation passes, ownership does not: nothing is written
    const res = await call('PUT', `/agent/price-tables/${table.id}`, t.agent).send({
      price1d: '1',
      win1d: '1',
      price2d: '1',
      win2d: '1',
      tiers3d: [],
      tiers4d: [],
    });
    expect([403, 404]).toContain(res.status);
  });

  it('reads brand names from the public list (agents cannot read /admin/categories)', async () => {
    expect((await call('GET', '/admin/categories?kind=kubera', t.agent)).status).toBe(403);
    const res = await request(app).get('/api/v1/categories?category=kubera');
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toEqual({ id: expect.any(Number), name: expect.any(String) });
  });
});
