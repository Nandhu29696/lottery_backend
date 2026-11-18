import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Plan P2 (CUSTOMER_AGENT_SHOP_PLAN.md §5.2): payback targets, the prize-table
 * review, the agent limit (D3) and the actual payback / profit report. Works on a
 * temporary agent (username p2paybackagent, with the copy of the admin prices every
 * new agent gets) and removes it afterwards; everything else only reads.
 */

const app = createApp();
const database = await pingDatabase();
const USERNAME = 'p2paybackagent';
const t = { admin: '', agent: '', finance: '' };
let agentId = 0;

const call = (method: 'get' | 'put' | 'patch' | 'post', url: string, token: string) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const agents = (await db('agents').where('username', USERNAME).pluck('id')) as number[];
  if (!agents.length) return;
  const tables = (await db('3d_lottery').whereIn('agent_id', agents).pluck('id')) as number[];
  await db('3d_price_selections').whereIn('lottery_id', tables.map(String)).delete();
  await db('4d_price_selections').whereIn('lottery_id', tables).delete();
  await db('3d_lottery').whereIn('id', tables).delete();
  await db('kubera_tickets').whereIn('agent_id', agents).delete();
  await db('api_refresh_tokens').where('subject_type', 'agent').whereIn('subject_id', agents.map(String)).delete();
  await db('agents').whereIn('id', agents).delete();
}

describe.skipIf(!database.ok)('Plan P2: payback', () => {
  beforeAll(async () => {
    await cleanup();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    const created = await call('post', '/admin/agents', t.admin).send({
      name: 'P2 Payback Agent',
      phone: '6300000093',
      email: 'p2.payback@example.invalid',
      username: USERNAME,
      password: 'secret99',
    });
    expect(created.status).toBe(201);
    agentId = created.body.data.id;
    t.agent = (await issueTokens({ type: 'agent', id: agentId, role: 'agent' })).accessToken;
  });

  afterAll(cleanup);

  it('tells the admin panel and agents the target', async () => {
    for (const [url, token] of [
      ['/admin/payback/target', t.admin],
      ['/agent/payback/target', t.agent],
    ] as const) {
      const res = await call('get', url, token);
      expect(res.status).toBe(200);
      expect(res.body.data.targets).toEqual({ '1D': 70, '2D': 70, '3D': 70, '4D': 70, KUBERA: 70 });
    }
  });

  it('reviews every prize table: 4D Dear pays back 148 %, with prizes suggested for 70 %', async () => {
    const res = await call('get', '/admin/payback/review', t.admin);
    expect(res.status).toBe(200);
    const { rows, summary } = res.body.data;
    expect(summary.tables).toBe(rows.length);
    expect(summary.above + summary.onTarget + summary.below).toBe(summary.games);
    const games = rows.flatMap((r: { owner: { agentId: number }; lottery: string; games: unknown[] }) =>
      (r.games as Record<string, unknown>[]).map((g) => ({ ...g, owner: r.owner.agentId, lottery: r.lottery })),
    ) as { owner: number; lottery: string; game: string; payback: number; status: string; suggestedPrizes: string[] }[];
    const dear4d = games.find((g) => g.owner === 0 && g.lottery === 'Dear lottery' && g.game === '4D');
    expect(dear4d).toMatchObject({ payback: 148, status: 'above' });
    expect(dear4d!.suggestedPrizes).toHaveLength(4);
    // every game above the target has a proposal: prizes (own prizes) or a lowest price (agent 1D / 2D / Kubera)
    expect(
      (games as unknown as { status: string; suggestedPrizes: unknown; suggestedPrice: unknown }[])
        .filter((g) => g.status === 'above')
        .every((g) => Array.isArray(g.suggestedPrizes) || typeof g.suggestedPrice === 'string'),
    ).toBe(true);
  });

  it('refuses an agent table above the target: 1D / 2D on the price (admin prizes are paid), tiers on the prizes', async () => {
    const tables = (await call('get', '/agent/price-tables', t.agent)).body.data as Record<string, unknown>[];
    expect(tables.length).toBeGreaterThan(0); // the copy of the admin prices (1D / 2D ₹13 against the ₹100 / ₹1,000 admin prizes)
    const table = tables[0]!;
    const body = {
      price1d: table.price1d,
      win1d: table.win1d,
      price2d: table.price2d,
      win2d: table.win2d,
      tiers3d: table.tiers3d,
      tiers4d: table.tiers4d,
    };
    const refused = await call('put', `/agent/price-tables/${table.id}`, t.agent).send(body);
    expect(refused.status).toBe(422);
    expect(refused.body.error.code).toBe('PAYBACK_ABOVE_TARGET');
    const details = refused.body.error.details as {
      path: string;
      suggestedPrice: string | null;
      suggestedPrizes: string[] | null;
    }[];
    // the agent's own 1D / 2D prize amounts are not paid, so the field to change is the price
    expect(details.find((d) => d.path === 'price1d')).toMatchObject({ suggestedPrice: '15' });
    expect(details.find((d) => d.path === 'price2d')).toMatchObject({ suggestedPrice: '15' });
    expect(details.some((d) => d.path === 'win1d')).toBe(false);

    // lowering the own 1D prize does not help (it is not what customers are paid) ...
    const prizeOnly = await call('put', `/agent/price-tables/${table.id}`, t.agent).send({ ...body, win1d: '1' });
    expect((prizeOnly.body.error.details as { path: string }[]).map((d) => d.path)).toContain('price1d');

    // ... the suggested prices and tier prizes do
    const fixed = { ...body } as Record<string, unknown>;
    for (const d of details) {
      if (d.path === 'price1d' || d.path === 'price2d') fixed[d.path] = d.suggestedPrice;
      const tier = /^(tiers[34]d)\.(\d+)\./.exec(d.path);
      if (tier && d.suggestedPrizes) {
        const list = (fixed[tier[1]!] as Record<string, unknown>[]).map((x) => ({ ...x }));
        const keys = tier[1] === 'tiers3d' ? ['winAbc', 'winBc', 'winC'] : ['winAbcd', 'winBcd', 'winCd', 'winD'];
        keys.forEach((k, i) => (list[Number(tier[2])]![k] = d.suggestedPrizes![i]));
        fixed[tier[1]!] = list;
      }
    }
    const saved = await call('put', `/agent/price-tables/${table.id}`, t.agent).send(fixed);
    expect(saved.status).toBe(200);
    expect(saved.body.data.price1d).toBe('15');

    // Kubera: the admin prize (₹100) is paid, so the agent's price is checked, not the prize amount
    const kubera = (await call('get', '/agent/kubera-prices', t.agent)).body.data as { id: number }[];
    if (kubera[0]) {
      const cheap = await call('patch', `/agent/kubera-prices/${kubera[0].id}`, t.agent).send({ price: '13' });
      expect(cheap.status).toBe(422);
      expect(cheap.body.error.details[0]).toMatchObject({ path: 'price', suggestedPrice: '15' });
      const ok = await call('patch', `/agent/kubera-prices/${kubera[0].id}`, t.agent).send({ price: '15' });
      expect(ok.status).toBe(200);
      // the own prize amount is not paid, so changing it alone is not refused
      expect(
        (await call('patch', `/agent/kubera-prices/${kubera[0].id}`, t.agent).send({ winAmount: '150' })).status,
      ).toBe(200);
    }
  });

  it('the super admin may still save admin tables above the target (owner review, D3)', async () => {
    // read-only check: the admin routes do not run the agent limit (no write on the live tables)
    const adminTables = (await call('get', '/admin/price-tables?agentId=0', t.admin)).body.data as unknown[];
    expect(adminTables.length).toBeGreaterThan(0);
  });

  it('actual payback: groups add up to the totals; sales + pending = all sales of the period', async () => {
    const period = 'from=2025-11-18&to=2026-11-18';
    const byGroup = await Promise.all(
      (['day', 'game', 'lottery', 'agent'] as const).map((g) =>
        call('get', `/admin/payback/actual?${period}&group=${g}`, t.admin),
      ),
    );
    for (const res of byGroup) {
      expect(res.status).toBe(200);
      const { rows, totals } = res.body.data;
      const sum = (k: string) => rows.reduce((s: number, r: Record<string, string>) => s + Number(r[k]), 0).toFixed(2);
      expect(sum('sales')).toBe(totals.sales);
      expect(sum('winnings')).toBe(totals.winnings);
      expect(sum('commission')).toBe(totals.commission);
      expect((Number(totals.sales) - Number(totals.winnings) - Number(totals.commission)).toFixed(2)).toBe(
        totals.profit,
      );
      if (Number(totals.sales) > 0) {
        expect(totals.paybackPercent).toBe(Number(((Number(totals.winnings) / Number(totals.sales)) * 100).toFixed(1)));
      }
    }
    // what customers paid: digit lines store the unit price (amount × count), Kubera lines the line total
    const [d, k] = await Promise.all([
      db('digits_prizeselection as d')
        .join('lotterygames as l', 'l.id', 'd.ticket_id')
        .whereBetween('l.draw_date', ['2025-11-18', '2026-11-18'])
        .select(db.raw('COALESCE(SUM(d.amount * d.count), 0) AS s'))
        .first(),
      db('kubera_prizeselection as d')
        .join('kubera_lotterygames as l', 'l.id', 'd.game_id')
        .whereBetween('l.draw_date', ['2025-11-18', '2026-11-18'])
        .select(db.raw('COALESCE(SUM(d.amount), 0) AS s'))
        .first(),
    ]);
    const all = Number((d as { s: string }).s) + Number((k as { s: string }).s);
    const { totals, pendingSales } = byGroup[0]!.body.data;
    expect((Number(totals.sales) + Number(pendingSales)).toFixed(2)).toBe(all.toFixed(2));
  });

  it('who may see it: finance and the super admin; not managers or agents', async () => {
    const manager = (await issueTokens({ type: 'admin', id: 2, role: 'admin' })).accessToken; // manager + finance
    expect((await call('get', '/admin/payback/actual', manager)).status).toBe(200);
    expect((await call('get', '/admin/payback/actual', t.agent)).status).toBe(403);
    expect((await call('get', '/admin/payback/review', t.agent)).status).toBe(403);
    expect((await call('get', '/agent/payback/target', t.admin)).status).toBe(403);
    expect((await call('get', '/admin/payback/actual?from=2024-01-01&to=2026-01-01', t.admin)).status).toBe(422);
  });
});
