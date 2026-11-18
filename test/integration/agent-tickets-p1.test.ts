import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Plan P1 (CUSTOMER_AGENT_SHOP_PLAN.md §2): an agent sees the tickets of their own
 * customers and who bought. Read-only. Figures must equal the admin reports
 * filtered by the same agent and period.
 */

const app = createApp();
const database = await pingDatabase();
const FROM = '2025-11-18';
const TO = '2026-11-18';
const t = { agent: '', admin: '' };
let agentId = 0;
let ownCustomers = new Set<number>();
let otherCustomer = 0;

const get = (url: string, token: string) => request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

describe.skipIf(!database.ok)('Plan P1: agent tickets and buyers', () => {
  beforeAll(async () => {
    // the agent whose customers bought the most digit tickets, so the checks have data
    const top = (await db('digits_prizeselection as d')
      .join('users as u', 'u.id', 'd.user_id')
      .join('agents as a', 'a.id', 'u.agent_id')
      .groupBy('u.agent_id')
      .orderByRaw('COUNT(*) DESC')
      .first('u.agent_id as id')) as { id: number } | undefined;
    agentId = top?.id ?? 12;
    ownCustomers = new Set((await db('users').where('agent_id', agentId).pluck('id')) as number[]);
    const other = (await db('users').whereNot('agent_id', agentId).whereNotNull('agent_id').first('id')) as
      { id: number } | undefined;
    otherCustomer = other?.id ?? 0;
    t.agent = (await issueTokens({ type: 'agent', id: agentId, role: 'agent' })).accessToken;
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
  });

  it('lists only my customers’ tickets, with totals equal to the admin report for my agent id', async () => {
    for (const game of ['digits', 'kubera'] as const) {
      const mine = await get(`/agent/tickets?game=${game}&from=${FROM}&to=${TO}&limit=100`, t.agent);
      expect(mine.status).toBe(200);
      const rows = mine.body.data.rows as { userId: number; status: string; winnings: string }[];
      expect(rows.every((r) => ownCustomers.has(r.userId))).toBe(true);
      expect(rows.every((r) => ['won', 'lost', 'waiting'].includes(r.status))).toBe(true);
      expect(rows.every((r) => (r.status === 'won') === Number(r.winnings) > 0)).toBe(true);

      const admin = await get(
        `/admin/reports/${game === 'digits' ? 'digit' : 'kubera'}-tickets?from=${FROM}&to=${TO}&agentId=${agentId}`,
        t.admin,
      );
      expect(admin.status).toBe(200);
      const { count, sales, winnings } = admin.body.data.totals;
      expect(mine.body.data.totals).toMatchObject({ count, sales, winnings });
      expect(mine.body.meta.total).toBeGreaterThanOrEqual(rows.length);
    }
  });

  it('filters by status, and the parts add up to the whole', async () => {
    const part = async (status?: string) =>
      (await get(`/agent/tickets?from=${FROM}&to=${TO}${status ? `&status=${status}` : ''}&limit=1`, t.agent)).body;
    const [all, won, lost, waiting] = await Promise.all([part(), part('won'), part('lost'), part('waiting')]);
    expect(won.meta.total + lost.meta.total + waiting.meta.total).toBe(all.meta.total);
    const sales = (b: { data: { totals: { sales: string } } }) => Number(b.data.totals.sales);
    expect((sales(won) + sales(lost) + sales(waiting)).toFixed(2)).toBe(sales(all).toFixed(2));
  });

  it('who bought: one row per customer, adding up to the ticket totals; "all" = digits + Kubera', async () => {
    const tickets = (game: string) => get(`/agent/tickets?game=${game}&from=${FROM}&to=${TO}&limit=1`, t.agent);
    const buyers = (game: string) => get(`/agent/buyers?game=${game}&from=${FROM}&to=${TO}`, t.agent);
    const [d, k, bd, bk, ball] = await Promise.all([
      tickets('digits'),
      tickets('kubera'),
      buyers('digits'),
      buyers('kubera'),
      buyers('all'),
    ]);
    expect(bd.status).toBe(200);
    expect(bd.body.data.totals.sales).toBe(d.body.data.totals.sales);
    expect(bk.body.data.totals.sales).toBe(k.body.data.totals.sales);
    expect(bd.body.data.totals.tickets).toBe(d.body.data.totals.count);
    expect(Number(ball.body.data.totals.sales).toFixed(2)).toBe(
      (Number(d.body.data.totals.sales) + Number(k.body.data.totals.sales)).toFixed(2),
    );
    const rows = ball.body.data.rows as { userId: number }[];
    expect(new Set(rows.map((r) => r.userId)).size).toBe(rows.length);
    expect(rows.every((r) => ownCustomers.has(r.userId))).toBe(true);
  });

  it('refuses another agent’s customer, admins, and over-long periods; CSV on request', async () => {
    if (otherCustomer) {
      expect((await get(`/agent/tickets?userId=${otherCustomer}`, t.agent)).status).toBe(404);
    }
    expect((await get('/agent/tickets', t.admin)).status).toBe(403);
    expect((await get('/agent/buyers', t.admin)).status).toBe(403);
    expect((await get('/agent/tickets?from=2024-01-01&to=2026-01-01', t.agent)).status).toBe(422);
    expect((await get('/agent/buyers?from=2026-02-01&to=2026-01-01', t.agent)).status).toBe(422);

    const csv = await get(`/agent/tickets?from=${FROM}&to=${TO}&format=csv`, t.agent);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\n')[0]).toContain('Customer');
    const buyersCsv = await get(`/agent/buyers?from=${FROM}&to=${TO}&format=csv`, t.agent);
    expect(buyersCsv.headers['content-type']).toContain('text/csv');
  });

  it('defaults to the last 30 days', async () => {
    const res = await get('/agent/buyers', t.agent);
    expect(res.status).toBe(200);
    expect(res.body.data.totals).toMatchObject({ buyers: expect.any(Number), sales: expect.any(String) });
  });
});
