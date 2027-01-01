import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Phase 9 management API: role matrix, catalogue, schedule, customers, agents
 * (commission rules, payouts), engagement and agent self-service. Everything is
 * created under a temporary sub-category / agent / customer and removed afterwards.
 */

const app = createApp();
const database = await pingDatabase();

const CATEGORY_NAME = 'Node Phase9 Test Lottery';
const AGENT_USERNAME = 'nodephase9agent';
const CUSTOMER_MOBILES = ['6300000091', '6300000092'];
const KUBERA_DATE = '2099-01-01';
const NOTE_TITLE = `phase9-test-${randomUUID().slice(0, 8)}`;
// A second-type admin row (admin.role = 2) WITHOUT role links: dashboard only, as in PHP.
// (admin id 2 itself became Manager + Finance in phase A1, so it is not used here.)
const DASHBOARD_ADMIN = 'nodephase9dashadmin';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

const tokens = { superAdmin: '', admin: '', agent: '', otherAgent: '', customer: '' };
const ids = {
  category: 0,
  type3d: 0,
  type3dB: 0,
  type4d: 0,
  adminTable: 0,
  agent: 0,
  customer: 0,
  customer2: 0,
  banner: 0,
  upi: 0,
};
const files: string[] = [];

const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, token = tokens.superAdmin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  await db('admin').where({ username: DASHBOARD_ADMIN, role: 2 }).delete();
  const category = await db('ticket_category').where({ category: '1', sub_category: CATEGORY_NAME }).first();
  // the test deletes its agent through the API; its leftover rows are found through ids.agent
  const agents = [
    ...new Set([
      ...(await db('agents').select('id').where('username', AGENT_USERNAME)).map((a: { id: number }) => a.id),
      ...(ids.agent ? [ids.agent] : []),
    ]),
  ];
  if (agents.length) {
    const tables = (await db('3d_lottery').select('id').whereIn('agent_id', agents)).map((t: { id: number }) => t.id);
    await db('3d_price_selections').whereIn('lottery_id', tables.map(String)).delete();
    await db('4d_price_selections').whereIn('lottery_id', tables).delete();
    await db('3d_lottery').whereIn('id', tables).delete();
    await db('agent_commision').whereIn('agent_id', agents).delete();
    await db('agent_commission_kubera').whereIn('agent_id', agents).delete();
    await db('commission_earned').whereIn('agent_id', agents).delete();
    await db('agent_payouts').whereIn('agent_id', agents).delete();
    await db('kubera_tickets').whereIn('agent_id', agents).delete();
    await db('api_refresh_tokens').where('subject_type', 'agent').whereIn('subject_id', agents.map(String)).delete();
    await db('agents').whereIn('id', agents).delete();
  }
  if (category) {
    const tables = (await db('3d_lottery').select('id').where('category', String(category.id))).map(
      (t: { id: number }) => t.id,
    );
    await db('3d_price_selections').whereIn('lottery_id', tables.map(String)).delete();
    await db('4d_price_selections').whereIn('lottery_id', tables).delete();
    await db('3d_lottery').whereIn('id', tables).delete();
    const draws = (await db('lotterygames').select('id').where('sub_category', String(category.id))).map(
      (d: { id: number }) => d.id,
    );
    await db('digits_prizeselection').whereIn('ticket_id', draws).delete();
    await db('lotterygames').whereIn('id', draws).delete();
    await db('lotterydigitgames').where('sub_category', String(category.id)).delete();
    await db('3d_4d_types').where('category_id', category.id).delete();
    await db('ticket_category').where('id', category.id).delete();
  }
  const users = (await db('users').select('id').whereIn('mobileNo', CUSTOMER_MOBILES)).map((u: { id: number }) => u.id);
  if (users.length) {
    await db('notifications').whereIn('user_id', users.map(String)).delete();
    await db('users').whereIn('id', users).delete();
  }
  await db('kubera_lotterygames').where('draw_date', KUBERA_DATE).delete();
  await db('notifications').where('title', NOTE_TITLE).delete();
  await db('banners').where('title', 'like', 'Phase9 test%').delete();
  await db('upi_details').where('name', 'like', 'Phase9 test%').delete();
  await db('api_idempotency_keys').where('endpoint', 'like', 'admin.agents.%').delete();
  for (const file of files) if (existsSync(file)) rmSync(file);
}

describe.skipIf(!database.ok)('Phase 9 management API', () => {
  beforeAll(async () => {
    await cleanup();
    tokens.superAdmin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    const [dashboardAdminId] = await db('admin').insert({
      username: DASHBOARD_ADMIN,
      password: 'x',
      Earned_amount: '0',
      role: 2,
    });
    tokens.admin = (await issueTokens({ type: 'admin', id: Number(dashboardAdminId), role: 'admin' })).accessToken;
    tokens.otherAgent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;
    for (const [i, mobile] of CUSTOMER_MOBILES.entries()) {
      const [id] = await db('users').insert({
        user_name: `Phase9 Customer ${i}`,
        mobileNo: mobile,
        amount: '0.00',
        wallet: '0.00',
        agent_id: null,
        profileImage: '',
        updated_at: '',
      });
      if (i === 0) ids.customer = Number(id);
      else ids.customer2 = Number(id);
    }
    tokens.customer = (await issueTokens({ type: 'customer', id: ids.customer, role: 'customer' })).accessToken;
  });

  afterAll(async () => {
    await cleanup();
  });

  it('role matrix: only the super admin manages; agents only reach /agent', async () => {
    const adminPaths = [
      '/admin/categories',
      '/admin/price-tables',
      '/admin/agents',
      '/admin/users',
      '/admin/banners',
      '/admin/draws',
    ];
    for (const p of adminPaths) {
      expect((await request(app).get(`/api/v1${p}`)).status).toBe(401);
      expect((await api('get', p, tokens.admin)).status).toBe(403); // admin.role = 2: dashboard only in PHP
      expect((await api('get', p, tokens.otherAgent)).status).toBe(403);
      expect((await api('get', p, tokens.customer)).status).toBe(403);
      expect((await api('get', p)).status).toBe(200);
    }
    expect((await api('get', '/agent/price-tables')).status).toBe(403);
    expect((await api('get', '/agent/price-tables', tokens.otherAgent)).status).toBe(200);
  });

  it('blocked numbers: saved per board, changed, unblocked', async () => {
    const list = async () =>
      ((await api('get', '/admin/number-rules')).body.data as { id: number; subCategoryId: number }[]).filter(
        (r) => r.subCategoryId === 7,
      );
    await db('api_number_rules').where('sub_category_id', 7).delete();
    const body = { subCategoryId: 7, positions: ['AB', 'BC'], numbers: ['12', '34', '12'], maxBuyers: null };
    try {
      expect((await api('post', '/admin/number-rules', tokens.admin).send(body)).status).toBe(403);
      expect((await api('post', '/admin/number-rules', tokens.otherAgent).send(body)).status).toBe(403);
      for (const bad of [{ numbers: ['123'] }, { positions: ['A', 'AB'] }, { subCategoryId: 2 }, { maxBuyers: 0 }])
        expect((await api('post', '/admin/number-rules').send({ ...body, ...bad })).status).toBe(422);
      expect((await api('post', '/admin/number-rules').send(body)).body.data.saved).toBe(4);
      // saving again changes the rule, it does not add a second one
      await api('post', '/admin/number-rules').send({ ...body, positions: ['AB'], numbers: ['12'], maxBuyers: 10 });
      const rows = await list();
      expect(rows).toHaveLength(4);
      expect(rows[0]).toMatchObject({ game: '2D', position: 'AB', number: '12', maxBuyers: 10 });
      const removed = await api('post', '/admin/number-rules/remove').send({ ids: rows.map((r) => r.id) });
      expect(removed.body.data).toEqual({ removed: 4 });
      expect(await list()).toEqual([]);
    } finally {
      await db('api_number_rules').where('sub_category_id', 7).delete();
    }
  });

  it('categories and game types: PHP duplicate rules, in-use protection', async () => {
    const created = await api('post', '/admin/categories').send({ kind: 'digits', name: CATEGORY_NAME });
    expect(created.status).toBe(201);
    ids.category = created.body.data.id;
    const dup = await api('post', '/admin/categories').send({ kind: 'digits', name: CATEGORY_NAME });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CATEGORY_EXISTS');

    const t3 = await api('post', '/admin/game-types').send({
      subCategoryId: ids.category,
      gameType: '3D',
      name: 'P9 Diamond',
    });
    const t3b = await api('post', '/admin/game-types').send({
      subCategoryId: ids.category,
      gameType: '3D',
      name: 'P9 Silver',
    });
    const t4 = await api('post', '/admin/game-types').send({
      subCategoryId: ids.category,
      gameType: '4D',
      name: 'P9 4D Gold',
    });
    expect([t3.status, t3b.status, t4.status]).toEqual([201, 201, 201]);
    ids.type3d = t3.body.data.id;
    ids.type3dB = t3b.body.data.id;
    ids.type4d = t4.body.data.id;
    // Kubera sub-category cannot hold 3D/4D types
    const wrong = await api('post', '/admin/game-types').send({ subCategoryId: 2, gameType: '3D', name: 'x' });
    expect(wrong.status).toBe(422);

    const inUse = await api('delete', `/admin/categories/${ids.category}`);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('CATEGORY_IN_USE');
    expect(inUse.body.error.details.gameTypes).toBe(3);
  });

  it('price tables: tiers validated, labels filled, duplicate refused', async () => {
    const body = {
      subCategoryId: ids.category,
      agentId: 0,
      price1d: '10',
      win1d: '100',
      price2d: 20,
      win2d: '1000',
      tiers3d: [
        { typeId: ids.type3d, ticketPrice: '70', winAbc: '25000', winBc: '1000', winC: '100' },
        { typeId: ids.type3dB, ticketPrice: '35', winAbc: '10000', winBc: '500', winC: '50' },
      ],
      tiers4d: [
        { typeId: ids.type4d, ticketPrice: '100', winAbcd: '500000', winBcd: '5000', winCd: '500', winD: '50' },
      ],
    };
    const wrongTier = await api('post', '/admin/price-tables').send({
      ...body,
      tiers3d: [{ typeId: ids.type4d, ticketPrice: '1' }],
    });
    expect(wrongTier.status).toBe(422);
    expect(wrongTier.body.error.details[0].path).toBe('tiers3d.0.typeId');

    const created = await api('post', '/admin/price-tables').send(body);
    expect(created.status).toBe(201);
    ids.adminTable = created.body.data.id;
    expect(created.body.data.price2d).toBe('20');
    expect(created.body.data.tiers3d.map((t: { label: string }) => t.label)).toEqual(['P9 Diamond', 'P9 Silver']);
    expect(created.body.data.tiers4d[0].label).toBe('P9 4D Gold');

    const dup = await api('post', '/admin/price-tables').send(body);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('PRICE_TABLE_EXISTS');

    const list = await api('get', `/admin/price-tables?agentId=0&subCategoryId=${ids.category}`);
    expect(list.body.data).toHaveLength(1);
  });

  // owner 2026-12-11: the most tickets one number may sell in a draw, per digit lottery and game
  it('ticket limits per number: listed per digit lottery, game and tier; set, removed, validated', async () => {
    const where = { sub_category_id: 7, game: '2D' };
    const saved = await db('api_number_limits').where(where).first();
    try {
      const list = await api('get', '/admin/number-limits');
      expect(list.status).toBe(200);
      expect(list.body.data.mode).toBe('off'); // not checked until switched on (owner approval)
      expect(list.body.data.lotteries).toContainEqual(
        expect.objectContaining({
          subCategoryId: 7,
          limits: expect.objectContaining({ '1D': expect.anything(), '2D': expect.anything() }),
          tiers: expect.arrayContaining([
            expect.objectContaining({ game: '3D' }),
            expect.objectContaining({ game: '4D' }),
          ]),
        }),
      );
      const set = await api('put', '/admin/number-limits').send({ subCategoryId: 7, game: '2D', maxTickets: 500 });
      expect(set.status).toBe(200);
      expect(set.body.data).toMatchObject({ subCategoryId: 7, game: '2D', maxTickets: 500 });
      const row = (await api('get', '/admin/number-limits')).body.data.lotteries.find(
        (l: { subCategoryId: number }) => l.subCategoryId === 7,
      );
      expect(row.limits['2D']).toBe(500);
      const removed = await api('put', '/admin/number-limits').send({ subCategoryId: 7, game: '2D', maxTickets: null });
      expect(removed.body.data).toMatchObject({ maxTickets: null, before: 500 });
      expect(await db('api_number_limits').where(where).first()).toBeUndefined();

      // owner 2026-12-13: each 3D / 4D tier has its own limit
      const tier3 = await db('3d_4d_types').where({ category_id: 7, game_type: 2 }).orderBy('id').first();
      const tier4 = await db('3d_4d_types').where('category_id', 7).whereNot('game_type', 2).orderBy('id').first();
      const tierWhere = { sub_category_id: 7, game: '3D', type_id: tier3.id };
      const savedTier = await db('api_number_limits').where(tierWhere).first();
      try {
        expect(row.tiers).toContainEqual({
          typeId: tier3.id,
          game: '3D',
          name: String(tier3.type_name).trim(),
          maxTickets: savedTier ? Number(savedTier.max_tickets) : null,
        });
        const setTier = await api('put', '/admin/number-limits').send({
          subCategoryId: 7,
          game: '3D',
          typeId: tier3.id,
          maxTickets: 15,
        });
        expect(setTier.status).toBe(200);
        expect(setTier.body.data).toMatchObject({ game: '3D', typeId: tier3.id, maxTickets: 15 });
        const after = (await api('get', '/admin/number-limits')).body.data.lotteries.find(
          (l: { subCategoryId: number }) => l.subCategoryId === 7,
        );
        expect(after.tiers.find((t: { typeId: number }) => t.typeId === tier3.id).maxTickets).toBe(15);
      } finally {
        await db('api_number_limits').where(tierWhere).delete();
        if (savedTier) await db('api_number_limits').insert(savedTier);
      }

      const kubera = await db('ticket_category').where('category', '3').first();
      const otherLotteryTier = await db('3d_4d_types').whereNot('category_id', 7).where('game_type', 2).first();
      for (const body of [
        { subCategoryId: 7, game: '5D', maxTickets: 1 },
        { subCategoryId: 7, game: '1D', maxTickets: 0 },
        { subCategoryId: kubera.id, game: '1D', maxTickets: 10 },
        // 3D / 4D: the tier is needed, must be of this lottery and of that game; 1D / 2D take none
        { subCategoryId: 7, game: '3D', maxTickets: 10 },
        { subCategoryId: 7, game: '3D', typeId: tier4.id, maxTickets: 10 },
        { subCategoryId: 7, game: '3D', typeId: otherLotteryTier.id, maxTickets: 10 },
        { subCategoryId: 7, game: '1D', typeId: tier3.id, maxTickets: 10 },
      ])
        expect((await api('put', '/admin/number-limits').send(body)).status).toBe(422);
      expect((await api('get', '/admin/number-limits', tokens.admin)).status).toBe(403);
      expect((await api('put', '/admin/number-limits', tokens.otherAgent).send({})).status).toBe(403);
    } finally {
      await db('api_number_limits').where(where).delete();
      if (saved) await db('api_number_limits').insert(saved);
    }
  });

  it('removing a tier is refused while a draw without result has tickets on it', async () => {
    const table = (await api('get', `/admin/price-tables/${ids.adminTable}`)).body.data;
    const silver = table.tiers3d[1];
    const [drawId] = await db('lotterygames').insert({
      category: '1',
      sub_category: String(ids.category),
      draw_date: '2099-01-02',
      draw_time: '13:00:00',
      start_time: '08:00:00',
      end_time: '12:55:00',
      created_at: '2099-01-01 00:00:00',
    });
    await db('digits_prizeselection').insert({
      user_id: ids.customer,
      ticket_id: drawId,
      draw_no: '',
      game_type: '3D',
      selected_position: 'ABC',
      number: '123',
      count: 1,
      amount: '35',
      winning_amount: '0',
      '3d_id': silver.id,
      '4d_id': 0,
      created_at: '2099-01-01 00:00:00',
    });
    const keepFirstOnly = {
      price1d: table.price1d,
      win1d: table.win1d,
      price2d: table.price2d,
      win2d: table.win2d,
      tiers3d: [{ ...table.tiers3d[0], label: undefined, typeName: undefined }],
      tiers4d: table.tiers4d.map((t: Record<string, unknown>) => ({ ...t, label: undefined, typeName: undefined })),
    };
    const refused = await api('put', `/admin/price-tables/${ids.adminTable}`).send(keepFirstOnly);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('TIER_IN_USE');

    // the draw with tickets cannot be deleted either
    const del = await api('delete', `/admin/draws/${drawId}`);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe('DRAW_IN_USE');

    await db('digits_prizeselection').where('ticket_id', drawId).delete();
    const ok = await api('put', `/admin/price-tables/${ids.adminTable}`).send({
      ...keepFirstOnly,
      tiers3d: [
        { ...keepFirstOnly.tiers3d[0], ticketPrice: '75' },
        { typeId: ids.type3dB, ticketPrice: '40' },
      ],
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data.tiers3d.map((t: { ticketPrice: string }) => t.ticketPrice)).toEqual(['75', '40']);
    expect(ok.body.data.tiers3d[0].id).toBe(table.tiers3d[0].id); // updated in place
    expect((await api('delete', `/admin/draws/${drawId}`)).status).toBe(200);
  });

  it('agents: PHP validation, $2y$ password, admin price tables copied with labels, staff login', async () => {
    const body = {
      name: 'Phase9 Agent',
      phone: '9990001112',
      email: 'phase9.agent@example.com',
      username: AGENT_USERNAME,
      password: 'secret99',
    };
    const created = await api('post', '/admin/agents').send(body);
    expect(created.status).toBe(201);
    ids.agent = created.body.data.id;
    expect(created.body.data.referralCode).toMatch(/^[0-9A-F]{8}$/);
    const stored = await db('agents').where('id', ids.agent).first();
    expect(stored.password).toMatch(/^\$2y\$10\$/);

    const dup = await api('post', '/admin/agents').send({ ...body, phone: '9990001113', email: 'x@example.com' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].path).toBe('username');

    const adminTables = await db('3d_lottery').where('agent_id', 0);
    const agentTables = await db('3d_lottery').where('agent_id', ids.agent);
    expect(agentTables).toHaveLength(adminTables.length);
    const copied = await db('3d_price_selections').whereIn(
      'lottery_id',
      agentTables.map((t: { id: number }) => String(t.id)),
    );
    const adminRows = await db('3d_price_selections').whereIn(
      'lottery_id',
      adminTables.map((t: { id: number }) => String(t.id)),
    );
    expect(copied.map((r: { type_name: string }) => r.type_name).sort()).toEqual(
      adminRows.map((r: { type_name: string }) => r.type_name).sort(),
    );

    const login = await request(app)
      .post('/api/v1/auth/staff/login')
      .send({ username: AGENT_USERNAME, password: 'secret99' });
    expect(login.status).toBe(200);
    tokens.agent = login.body.data.accessToken;
  });

  it('agent self-service is limited to the agent own rows', async () => {
    const own = await api('get', '/agent/price-tables', tokens.agent);
    expect(own.status).toBe(200);
    expect(own.body.data.every((t: { agentId: number }) => t.agentId === ids.agent)).toBe(true);
    const mine = own.body.data.find((t: { subCategoryId: number }) => t.subCategoryId === ids.category);

    // another owner's table: invisible
    expect((await api('get', `/agent/price-tables/${ids.adminTable}`, tokens.agent)).status).toBe(404);
    expect(
      (
        await api('put', `/agent/price-tables/${ids.adminTable}`, tokens.agent).send({
          price1d: 1,
          win1d: 1,
          price2d: 1,
          win2d: 1,
        })
      ).status,
    ).toBe(404);

    const tiers = (list: Record<string, unknown>[], prizes: string[], factor: number) =>
      list.map((t) => ({
        ...t,
        label: undefined,
        typeName: undefined,
        ...Object.fromEntries(prizes.map((k) => [k, String(Math.floor(Number(t[k] || 0) * factor))])),
      }));
    const body = (factor: number, price: string) => ({
      price1d: price,
      win1d: mine.win1d,
      price2d: price,
      win2d: mine.win2d,
      tiers3d: tiers(mine.tiers3d, ['winAbc', 'winBc', 'winC'], factor),
      tiers4d: tiers(mine.tiers4d, ['winAbcd', 'winBcd', 'winCd', 'winD'], factor),
    });
    // plan P2 / D3: at ₹12 the admin 1D / 2D prizes (what the agent's customers are paid) pay back over 70 %
    const over = await api('put', `/agent/price-tables/${mine.id}`, tokens.agent).send(body(1, '12'));
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('PAYBACK_ABOVE_TARGET');
    // at ₹20 the admin prizes pay back 50 %; tiers (own prizes) at 40 % of the copy
    const edit = await api('put', `/agent/price-tables/${mine.id}`, tokens.agent).send(body(0.4, '20'));
    expect(edit.status).toBe(200);
    expect(edit.body.data.price1d).toBe('20');
    expect(edit.body.data.agentId).toBe(ids.agent);
    const audit = await db('api_audit_log')
      .where({ action: 'agent.price_table.update', entity_id: String(mine.id) })
      .first();
    expect(audit.actor_type).toBe('agent');
  });

  // owner 2026-12-14: a 4D tier added to the admin prices shows on the agents' tables too
  it('a tier added to the admin prices is copied to agent tables; agent prices are kept', async () => {
    const type = await api('post', '/admin/game-types').send({
      subCategoryId: ids.category,
      gameType: '4D',
      name: 'P9 4D Platinum',
    });
    expect(type.status).toBe(201);
    const platinum = type.body.data.id as number;
    const strip = (list: Record<string, unknown>[]) =>
      list.map((t) => ({ ...t, label: undefined, typeName: undefined }));
    const admin = (await api('get', `/admin/price-tables/${ids.adminTable}`)).body.data;
    const agentBefore = (await api('get', '/agent/price-tables', tokens.agent)).body.data.find(
      (t: { subCategoryId: number }) => t.subCategoryId === ids.category,
    );
    try {
      const saved = await api('put', `/admin/price-tables/${ids.adminTable}`).send({
        price1d: admin.price1d,
        win1d: admin.win1d,
        price2d: admin.price2d,
        win2d: admin.win2d,
        tiers3d: strip(admin.tiers3d),
        tiers4d: [
          ...strip(admin.tiers4d),
          { typeId: platinum, ticketPrice: '60', winAbcd: '200000', winBcd: '2000', winCd: '200', winD: '20' },
        ],
      });
      expect(saved.status).toBe(200);
      // read again, as after a reload
      const reread = (await api('get', `/admin/price-tables/${ids.adminTable}`)).body.data;
      expect(reread.tiers4d.map((t: { typeName: string }) => t.typeName)).toEqual(['P9 4D Gold', 'P9 4D Platinum']);

      const agentAfter = (await api('get', `/agent/price-tables/${agentBefore.id}`, tokens.agent)).body.data;
      const copied = agentAfter.tiers4d.find((t: { typeId: number }) => t.typeId === platinum);
      expect(copied).toMatchObject({ ticketPrice: '60', winAbcd: '200000', label: 'P9 4D Platinum' });
      // the agent's own prices are not touched
      expect(agentAfter.price1d).toBe(agentBefore.price1d);
      expect(agentAfter.tiers4d[0]).toEqual(agentBefore.tiers4d[0]);
      expect(agentAfter.tiers3d).toEqual(agentBefore.tiers3d);
      const audit = await db('api_audit_log')
        .where({ action: 'admin.price_table.update', entity_id: String(ids.adminTable) })
        .orderBy('id', 'desc')
        .first();
      expect(JSON.stringify(audit)).toContain('sharedWithAgents');

      // saving the admin table again (nothing added) does not copy it back to a table that dropped it
      await db('4d_price_selections').where({ lottery_id: agentBefore.id, type_id: platinum }).delete();
      const again = await api('put', `/admin/price-tables/${ids.adminTable}`).send({
        price1d: reread.price1d,
        win1d: reread.win1d,
        price2d: reread.price2d,
        win2d: reread.win2d,
        tiers3d: strip(reread.tiers3d),
        tiers4d: strip(reread.tiers4d),
      });
      expect(again.status).toBe(200);
      expect(await db('4d_price_selections').where({ lottery_id: agentBefore.id, type_id: platinum })).toEqual([]);
    } finally {
      await db('4d_price_selections').where('type_id', platinum).delete();
      await db('3d_4d_types').where('id', platinum).delete();
    }
  });

  it('commission rules: stored under the admin price-table id, tiers must be the agent own', async () => {
    const agentTable = (await api('get', '/agent/price-tables', tokens.agent)).body.data.find(
      (t: { subCategoryId: number }) => t.subCategoryId === ids.category,
    );
    const foreign = await api('put', `/admin/agents/${ids.agent}/commissions/digits/${ids.category}`).send({
      com1d: '1',
      tiers3d: [
        {
          priceSelectionId: (await api('get', `/admin/price-tables/${ids.adminTable}`)).body.data.tiers3d[0].id,
          ticketCom: '5',
        },
      ],
    });
    expect(foreign.status).toBe(422);

    const set = await api('put', `/admin/agents/${ids.agent}/commissions/digits/${ids.category}`).send({
      com1d: '1',
      com2d: '2',
      winCom1d: '3',
      winCom2d: '4',
      tiers3d: [
        { priceSelectionId: agentTable.tiers3d[0].id, ticketCom: '5', winAbcCom: 50, winBcCom: 10, winCCom: 1 },
      ],
      tiers4d: [{ priceSelectionId: agentTable.tiers4d[0].id, ticketCom: '6', winAbcdCom: 100 }],
    });
    expect(set.status).toBe(200);
    const rows = await db('agent_commision').where('agent_id', ids.agent).orderBy('id');
    expect(rows).toHaveLength(2);
    expect(rows.every((r: { lottery_id: number }) => r.lottery_id === ids.adminTable)).toBe(true);
    expect(rows[0]['3d_price_selection_id']).toBe(agentTable.tiers3d[0].id);
    expect(rows[1]['4d_com']).toBe('6');
    expect(set.body.data.digits[0].subCategoryId).toBe(ids.category);

    // replacing keeps one row set; 1D/2D only still stores a row
    await api('put', `/admin/agents/${ids.agent}/commissions/digits/${ids.category}`).send({ com1d: '9' });
    const replaced = await db('agent_commision').where('agent_id', ids.agent);
    expect(replaced).toHaveLength(1);
    expect(replaced[0]['1d_com']).toBe('9');

    for (const ticketCommission of ['2', '3']) {
      const k = await api('put', `/admin/agents/${ids.agent}/commissions/kubera/2`).send({
        ticketCommission,
        winCommission: '5',
      });
      expect(k.status).toBe(200);
    }
    const kubera = await db('agent_commission_kubera').where('agent_id', ids.agent);
    expect(kubera).toHaveLength(1);
    expect(kubera[0].ticket_commission).toBe('3.00');
  });

  it('payouts: locked balance, idempotent, never overdrawn under concurrency', async () => {
    await db('commission_earned').insert({ agent_id: ids.agent, total_sales: '1000.00', commission_earned: '100.00' });
    const key = `p9-${randomUUID()}`;
    const pay = () =>
      api('post', `/admin/agents/${ids.agent}/payouts`).set('Idempotency-Key', key).send({ amount: '30' });
    const first = await pay();
    expect(first.status).toBe(201);
    expect(first.body.data.balanceAfter).toBe('70.00');
    expect(first.body.data.time).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    const replay = await pay();
    expect(replay.headers['idempotent-replayed']).toBe('true');

    const tooMuch = await api('post', `/admin/agents/${ids.agent}/payouts`)
      .set('Idempotency-Key', `p9-${randomUUID()}`)
      .send({ amount: '100' });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_BALANCE');
    expect(
      (
        await api('post', `/admin/agents/${ids.agent}/payouts`)
          .set('Idempotency-Key', `p9-${randomUUID()}`)
          .send({ amount: '-5' })
      ).status,
    ).toBe(422);

    const parallel = await Promise.all(
      Array.from({ length: 5 }, () =>
        api('post', `/admin/agents/${ids.agent}/payouts`)
          .set('Idempotency-Key', `p9-${randomUUID()}`)
          .send({ amount: '20' }),
      ),
    );
    expect(parallel.filter((r) => r.status === 201)).toHaveLength(3);
    const row = await db('commission_earned').where('agent_id', ids.agent).first();
    expect(row.commission_earned).toBe('10.00');
    const history = await api('get', `/admin/agent-payouts?agentId=${ids.agent}`);
    expect(history.body.data.total).toBe('90.00');
    expect((await api('get', '/agent/payouts', tokens.agent)).body.data.payouts).toHaveLength(4);
  });

  it('agent deletion is refused while commission is unpaid; customers move to no agent', async () => {
    await db('users').where('id', ids.customer2).update({ agent_id: ids.agent });
    const refused = await api('delete', `/admin/agents/${ids.agent}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('AGENT_HAS_BALANCE');
    const agentUsers = await api('get', `/admin/agents/${ids.agent}/users`);
    expect(agentUsers.body.data.map((u: { id: number }) => u.id)).toEqual([ids.customer2]);
    expect((await api('get', '/agent/users', tokens.agent)).body.data).toHaveLength(1);
  });

  it('customers: wallet changes need a reason and are audited; unique mobile; delete protection', async () => {
    expect((await api('patch', `/admin/users/${ids.customer}`).send({ wallet: '500' })).status).toBe(422);
    const clash = await api('patch', `/admin/users/${ids.customer}`).send({ mobile: CUSTOMER_MOBILES[1] });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('MOBILE_IN_USE');

    const set = await api('patch', `/admin/users/${ids.customer}`).send({
      wallet: '500',
      reason: 'manual correction test',
    });
    expect(set.status).toBe(200);
    expect(set.body.data.wallet).toBe('500.00');
    const audit = await db('api_audit_log')
      .where({ action: 'admin.user.wallet_adjust', entity_id: String(ids.customer) })
      .orderBy('id', 'desc')
      .first();
    const json = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
    expect(json(audit.before_json).wallet).toBe('0.00');
    expect(json(audit.after_json)).toMatchObject({ wallet: '500', reason: 'manual correction test' });

    const refused = await api('delete', `/admin/users/${ids.customer}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('USER_HAS_BALANCE');

    const search = await api('get', `/admin/users?search=${CUSTOMER_MOBILES[0]}`);
    expect(search.body.data.map((u: { id: number }) => u.id)).toEqual([ids.customer]);
    const csv = await api('get', '/admin/users.csv?search=Phase9');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\r\n')[0]).toBe('S. No,User,MobileNo,Wallet,Winnings,Referral Code,Agent');

    await api('patch', `/admin/users/${ids.customer}`).send({ wallet: '0', reason: 'reset after test' });
    expect((await api('delete', `/admin/users/${ids.customer}`)).status).toBe(200);
    expect(await db('users').where('id', ids.customer).first()).toBeUndefined();
  });

  it('schedule: templates and draws with PHP duplicate rules; Kubera day generation', async () => {
    const template = {
      subCategoryId: ids.category,
      startDate: '2099-01-01',
      startTime: '08:00',
      endTime: '12:55',
      drawTime: '13:00',
    };
    const created = await api('post', '/admin/draw-templates').send(template);
    expect(created.status).toBe(201);
    expect((await api('post', '/admin/draw-templates').send(template)).status).toBe(409);
    expect((await api('post', '/admin/draw-templates').send({ ...template, endTime: '13:30' })).status).toBe(422);
    const patched = await api('patch', `/admin/draw-templates/${created.body.data.id}`).send({ endTime: '12:50' });
    expect(patched.body.data.endTime).toBe('12:50:00');

    const draw = {
      subCategoryId: ids.category,
      drawDate: '2099-01-03',
      startTime: '08:00',
      endTime: '12:55',
      drawTime: '13:00',
    };
    const d = await api('post', '/admin/draws').send(draw);
    expect(d.status).toBe(201);
    expect((await api('post', '/admin/draws').send(draw)).status).toBe(409);
    const list = await api('get', `/admin/draws?subCategoryId=${ids.category}&from=2099-01-01`);
    expect(list.body.data[0]).toMatchObject({ id: d.body.data.id, resultDeclared: false, ticketsSold: 0 });
    expect((await api('patch', `/admin/draws/${d.body.data.id}`).send({ drawTime: '13:05' })).body.data.drawTime).toBe(
      '13:05:00',
    );
    expect((await api('delete', `/admin/draws/${d.body.data.id}`)).status).toBe(200);

    const day = await api('post', '/admin/kubera-draws/generate').send({ date: KUBERA_DATE });
    expect(day.status).toBe(201);
    const generated = await db('kubera_lotterygames').where('draw_date', KUBERA_DATE).orderBy('draw_time');
    expect(generated).toHaveLength(21 * day.body.data.results.length);
    expect(generated[0]).toMatchObject({ start_time: '09:00:00', end_time: '09:57:00', draw_time: '10:00:00' });
    const again = await api('post', '/admin/kubera-draws/generate').send({ date: KUBERA_DATE });
    expect(again.status).toBe(409);
    expect(
      (await api('get', `/admin/kubera-draws?from=${KUBERA_DATE}&to=${KUBERA_DATE}&limit=100`)).body.meta.total,
    ).toBe(generated.length);
  });

  it('banners and UPI accounts: PHP file names, content-checked uploads', async () => {
    const banner = await api('post', '/admin/banners')
      .field('title', 'Phase9 test banner')
      .field('startDate', '2099-01-01')
      .field('endDate', '2099-12-31')
      .attach('image', PNG, 'promo one.png');
    expect(banner.status).toBe(201);
    expect(banner.body.data.imageUrl).toMatch(/\/banners\/\d{10}_promoone\.png$/);
    ids.banner = banner.body.data.id;
    files.push(path.resolve(env.UPLOAD_ROOT, env.UPLOAD_DIR_BANNERS, banner.body.data.imageUrl.split('/').pop()));

    const fake = await api('post', '/admin/banners')
      .field('title', 'Phase9 test fake')
      .field('startDate', '2099-01-01')
      .field('endDate', '2099-12-31')
      .attach('image', Buffer.from('not an image'), 'x.png');
    expect(fake.status).toBe(422);
    expect((await api('patch', `/admin/banners/${ids.banner}`).field('status', 'inactive')).body.data.status).toBe(
      'inactive',
    );
    expect((await api('delete', `/admin/banners/${ids.banner}`)).status).toBe(200);

    const badSlot = await api('post', '/admin/payment-accounts')
      .field('name', 'Phase9 test upi')
      .field('upiId', 'phase9@okaxis')
      .field('timeSlot', 'any time')
      .attach('qrCode', PNG, 'qr.png');
    expect(badSlot.status).toBe(422);
    const upi = await api('post', '/admin/payment-accounts')
      .field('name', 'Phase9 test upi')
      .field('upiId', 'phase9@okaxis')
      .field('timeSlot', '06:00 AM - 09:00 AM')
      .attach('qrCode', PNG, 'qr.png');
    expect(upi.status).toBe(201);
    const qrName = upi.body.data.qrCodeUrl.split('/').pop();
    expect(qrName).toMatch(/^[0-9a-f]{32}\.png$/);
    files.push(path.resolve(env.UPLOAD_ROOT, env.UPLOAD_DIR_QR, qrName));
    // the daily deposit limit: ₹1,00,000 by default, the owner can raise it per account
    const limitOf = async () =>
      (await api('get', '/admin/payment-accounts')).body.data.find((a: { id: number }) => a.id === upi.body.data.id)
        .dailyLimit;
    expect(await limitOf()).toBe('100000.00');
    const raised = await api('patch', `/admin/payment-accounts/${upi.body.data.id}`).field('dailyLimit', '250000');
    expect(raised.status).toBe(200);
    expect(await limitOf()).toBe('250000.00');
    expect((await api('patch', `/admin/payment-accounts/${upi.body.data.id}`).field('dailyLimit', '0')).status).toBe(
      422,
    );
    // owner 2026-12-08: deposits waiting for approval show on the card; expired ones and decided ones do not
    const accountOf = async () =>
      (await api('get', '/admin/payment-accounts')).body.data.find((a: { id: number }) => a.id === upi.body.data.id);
    expect(await accountOf()).toMatchObject({ pendingCount: 0, pendingAmount: '0.00', acceptedToday: '0.00' });
    const waiting = [];
    for (const [amount, status, expires] of [
      ['150.00', 0, '2999-01-01 00:00:00'],
      ['250.50', 0, '2999-01-01 00:00:00'],
      ['900.00', 0, '2000-01-01 00:00:00'], // expired
      ['700.00', 2, '2999-01-01 00:00:00'], // rejected
    ] as const) {
      const [id] = await db('recharge_request').insert({
        user_id: ids.customer2,
        name: 'pending card test',
        amount,
        account_id: upi.body.data.id,
        transactionId: `PCT${Date.now()}${waiting.length}`,
        payment_proof: '',
        status,
        is_read: 0,
      });
      await db('api_deposit_request_settings').insert({ recharge_request_id: Number(id), expires_at: expires });
      waiting.push(Number(id));
    }
    expect(await accountOf()).toMatchObject({ pendingCount: 2, pendingAmount: '400.50', acceptedToday: '0.00' });
    // routing: waiting deposits keep room for themselves; a full account is skipped and says why
    expect(
      (await api('patch', `/admin/payment-accounts/${upi.body.data.id}/enabled`).send({ enabled: true })).status,
    ).toBe(200);
    expect(await accountOf()).toMatchObject({ status: 'receiving', availableForNew: '249599.50' });
    await api('patch', `/admin/payment-accounts/${upi.body.data.id}`).field('dailyLimit', '400');
    const reserved = await accountOf();
    expect(reserved).toMatchObject({ status: 'limit_reserved', availableForNew: '0.00', enabled: true });
    expect(reserved.statusReason).toMatch(/waiting/);
    await api('patch', `/admin/payment-accounts/${upi.body.data.id}/enabled`).send({ enabled: false });
    const off = await accountOf();
    expect(off).toMatchObject({ status: 'disabled', disabledBy: expect.any(String) });
    expect(off.disabledAt).toEqual(expect.any(String));
    await db('api_deposit_request_settings').whereIn('recharge_request_id', waiting).delete();
    await db('recharge_request').whereIn('id', waiting).delete();
    await db('api_payment_account_settings').where('account_id', upi.body.data.id).delete();
    expect((await api('delete', `/admin/payment-accounts/${upi.body.data.id}`)).status).toBe(200);
  });

  it('notifications: one customer, or every customer in one statement', async () => {
    const single = await api('post', '/admin/notifications').send({
      title: NOTE_TITLE,
      message: 'hello one',
      userId: ids.customer2,
    });
    expect(single.body.data.recipients).toBe(1);
    const customers = Number(((await db('users').count({ n: '*' }).first()) as { n: number }).n);
    const broadcast = await api('post', '/admin/notifications').send({ title: NOTE_TITLE, message: 'hello all' });
    expect(broadcast.status).toBe(201);
    expect(broadcast.body.data.recipients).toBe(customers);

    const list = await api('get', '/admin/notifications?limit=100');
    const entry = list.body.data.find(
      (n: { title: string; message: string }) => n.title === NOTE_TITLE && n.message === 'hello all',
    );
    expect(entry.recipients).toBe(customers);
    const removed = await api('delete', `/admin/notifications/${entry.id}`);
    expect(removed.body.data.deleted).toBe(customers);
    expect(await db('notifications').where({ title: NOTE_TITLE, message: 'hello all' }).first()).toBeUndefined();

    const support = await api('get', '/admin/support-requests?limit=5');
    expect(support.status).toBe(200);
  });

  it('commission report keeps the PHP grouping and totals', async () => {
    const report = await api(
      'get',
      '/admin/agent-commission-report?kind=digits&agentId=12&from=2000-01-01&to=2099-12-31',
    );
    expect(report.status).toBe(200);
    const raw = (await db('agent_commission_earned')
      .where({ agent_id: 12, category: 1 })
      .sum({ tc: 'ticket_commission', n: 'count' })
      .first()) as { tc: string; n: string };
    expect(report.body.data.totals.ticketCommission).toBe(Number(raw.tc).toFixed(2));
    expect(report.body.data.totals.tickets).toBe(Number(raw.n));
    // owner 2026-12-10: ticket commission = commission rate + price margin, per line and in total
    const cents = (v: string) => Math.round(Number(v) * 100);
    for (const l of report.body.data.lines as {
      ticketCommission: string;
      rateCommission: string;
      priceMargin: string;
    }[])
      expect(cents(l.rateCommission) + cents(l.priceMargin)).toBe(cents(l.ticketCommission));
    const t = report.body.data.totals;
    expect(cents(t.rateCommission) + cents(t.priceMargin)).toBe(cents(t.ticketCommission));
    const kubera = await api('get', '/admin/agent-commission-report?kind=kubera&from=2000-01-01&to=2099-12-31');
    expect(kubera.status).toBe(200);
    const k = kubera.body.data.totals;
    expect(cents(k.rateCommission) + cents(k.priceMargin)).toBe(cents(k.ticketCommission));
    // owner 2026-12-10: one line per agent, with our price and the agent's price;
    // margin = tickets × (agent price − our price) whenever both prices are known
    type PricedLine = {
      agentId: number;
      agentName: string | null;
      tickets: number;
      ourPrice: string | null;
      agentPrice: string | null;
      priceMargin: string;
      rateCommission: string;
      ratePerTicket: string;
    };
    const allLines = [...(report.body.data.lines as PricedLine[]), ...(kubera.body.data.lines as PricedLine[])];
    for (const l of report.body.data.lines as PricedLine[]) expect(l.agentId).toBe(12);
    for (const l of allLines) {
      expect(l).toHaveProperty('agentName');
      if (l.ourPrice !== null && l.agentPrice !== null)
        expect(cents(l.priceMargin)).toBe(l.tickets * (cents(l.agentPrice) - cents(l.ourPrice)));
      // owner 2026-12-10: rate per ticket × tickets = the commission part (to the cent, rounded)
      if (l.tickets > 0)
        expect(Math.abs(cents(l.ratePerTicket) * l.tickets - cents(l.rateCommission))).toBeLessThanOrEqual(
          l.tickets / 2,
        );
    }
    expect(
      (await api('get', '/agent/commission-report?from=2000-01-01', tokens.otherAgent)).body.data.filter.agentId,
    ).toBe(12);
  });

  it('a category is deleted once nothing uses it', async () => {
    await db('commission_earned').where('agent_id', ids.agent).update({ commission_earned: '0.00' });
    const del = await api('delete', `/admin/agents/${ids.agent}`);
    expect(del.status).toBe(200);
    expect(del.body.data.customersMoved).toBe(1);
    expect((await db('users').where('id', ids.customer2).first()).agent_id).toBe(0);

    expect((await api('delete', `/admin/price-tables/${ids.adminTable}`)).status).toBe(200);
    expect(await db('3d_price_selections').where('lottery_id', String(ids.adminTable)).first()).toBeUndefined();
    // the deleted agent's copy of the table stays behind, as in PHP; remove it so the category is free
    const leftovers = (await db('3d_lottery').select('id').where('category', String(ids.category))).map(
      (t: { id: number }) => t.id,
    );
    await db('3d_price_selections').whereIn('lottery_id', leftovers.map(String)).delete();
    await db('4d_price_selections').whereIn('lottery_id', leftovers).delete();
    await db('3d_lottery').whereIn('id', leftovers).delete();
    await db('lotterydigitgames').where('sub_category', String(ids.category)).delete();
    for (const id of [ids.type3d, ids.type3dB, ids.type4d])
      expect((await api('delete', `/admin/game-types/${id}`)).status).toBe(200);
    expect((await api('delete', `/admin/categories/${ids.category}`)).status).toBe(200);
  });
});
