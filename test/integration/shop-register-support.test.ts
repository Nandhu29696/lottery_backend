import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Owner, 2026-12-06: (1) shop self-registration on v1 (POST /api/v1/shop/register),
 * (4) v1 support requests for shops and agents, shown on the admin Support screen
 * with who sent them. Uses its own region, area, shop and agent and removes them.
 */

const app = createApp();
const database = await pingDatabase();
const REGION = 'SR Test Region';
const MOBILE = '6300000095';
const AGENT_USERNAME = 'srsupportagent';
const ids = { region: 0, area: 0, shop: 0, agent: 0 };
const t = { admin: '', shop: '', agent: '' };
let firstToken = 0;

const api = (method: 'get' | 'post' | 'delete', url: string, token = t.admin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const shops = (await db('api_shops').where('mobile', MOBILE).pluck('id')) as number[];
  const agents = (await db('agents').where('username', AGENT_USERNAME).pluck('id')) as number[];
  const senders = [...shops.map((id) => ['shop', id] as const), ...agents.map((id) => ['agent', id] as const)];
  for (const [type, id] of senders) {
    const requests = (await db('api_support_senders')
      .where({ sender_type: type, sender_id: id })
      .pluck('support_request_id')) as number[];
    await db('api_support_senders').whereIn('support_request_id', requests).delete();
    await db('support_requests').whereIn('id', requests).where('user_id', 0).delete();
  }
  if (shops.length) {
    await db('api_account_approvals').where('subject_type', 'shop').whereIn('subject_id', shops).delete();
    await db('api_refresh_tokens').where('subject_type', 'shop').whereIn('subject_id', shops.map(String)).delete();
    await db('api_shops').whereIn('id', shops).delete();
  }
  if (agents.length) {
    const tables = (await db('3d_lottery').whereIn('agent_id', agents).pluck('id')) as number[];
    await db('3d_price_selections').whereIn('lottery_id', tables.map(String)).delete();
    await db('4d_price_selections').whereIn('lottery_id', tables).delete();
    await db('3d_lottery').whereIn('id', tables).delete();
    await db('kubera_tickets').whereIn('agent_id', agents).delete();
    await db('api_refresh_tokens').where('subject_type', 'agent').whereIn('subject_id', agents.map(String)).delete();
    await db('agents').whereIn('id', agents).delete();
  }
  const regions = (await db('api_shop_regions').where('name', REGION).pluck('id')) as number[];
  if (regions.length) {
    await db('api_shop_areas').whereIn('region_id', regions).delete();
    await db('api_shop_regions').whereIn('id', regions).delete();
  }
}

describe.skipIf(!database.ok)('shop registration on v1, and support from shops and agents', () => {
  beforeAll(async () => {
    await cleanup();
    firstToken = Number((await db('api_refresh_tokens').max({ m: 'id' }).first())?.m ?? 0);
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    ids.region = (await api('post', '/admin/shop-regions').send({ name: REGION })).body.data.id;
    ids.area = (await api('post', '/admin/shop-areas').send({ name: 'SR Area', regionId: ids.region })).body.data.id;
    const agent = await api('post', '/admin/agents').send({
      name: 'SR Support Agent',
      phone: '6300000096',
      email: 'sr.support@example.invalid',
      username: AGENT_USERNAME,
      password: 'secret99',
    });
    expect(agent.status, JSON.stringify(agent.body)).toBe(201);
    ids.agent = agent.body.data.id;
    t.agent = (await issueTokens({ type: 'agent', id: ids.agent, role: 'agent' })).accessToken;
  });

  afterAll(async () => {
    await cleanup();
    await db('api_refresh_tokens')
      .where('id', '>', firstToken)
      .where({ subject_type: 'admin', subject_id: '1' })
      .delete();
  });

  it('a shop registers on v1 with the old rules and waits for activation', async () => {
    const body = {
      name: 'SR Shop',
      mobile: MOBILE,
      deviceId: 'SRDEV1',
      regionId: ids.region,
      areaId: ids.area,
      uniqueName: 'srq',
    };
    // public: no token needed; the region and area lists are public too
    expect((await request(app).get(`/api/v1/admin/shop-areas?regionId=${ids.region}`)).status).toBe(200);
    const missing = await request(app).post('/api/v1/shop/register').send({ name: 'SR Shop' });
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe('VALIDATION_FAILED');
    const badCode = await request(app)
      .post('/api/v1/shop/register')
      .send({ ...body, uniqueName: 'TOOLONG' });
    expect(badCode.status).toBe(422);
    const wrongArea = await request(app)
      .post('/api/v1/shop/register')
      .send({ ...body, areaId: 999999 });
    expect(wrongArea.status).toBe(422);

    const created = await request(app).post('/api/v1/shop/register').send(body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.data).toMatchObject({
      shopName: 'SR Shop',
      mobile: MOBILE,
      uniqueName: 'SRQ',
      regionId: ids.region,
      regionName: REGION,
      areaId: ids.area,
      areaName: 'SR Area',
      active: false,
    });
    expect(created.body.data.accessToken).toBeUndefined();
    ids.shop = created.body.data.id;
    const row = await db('api_shops').where('id', ids.shop).first();
    expect(Number(row.status)).toBe(0);
    expect(
      await db('api_account_approvals').where({ subject_type: 'shop', subject_id: ids.shop }).first(),
    ).toMatchObject({ status: 'pending' });

    const again = await request(app).post('/api/v1/shop/register').send(body);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('MOBILE_EXISTS');
    // not active yet: sign-in is refused
    const login = await request(app).post('/api/v1/auth/shop/login').send({ mobile: MOBILE, deviceId: 'SRDEV1' });
    expect(login.status).toBeGreaterThanOrEqual(400);
  });

  it('shops and agents send support messages; the admin sees who sent each', async () => {
    t.shop = (await issueTokens({ type: 'shop', id: ids.shop, role: 'shop' })).accessToken;

    expect((await api('post', '/shop/support-requests', t.shop).send({ message: '' })).status).toBe(422);
    expect((await request(app).post('/api/v1/shop/support-requests').send({ message: 'x' })).status).toBe(401);
    // the routes are per role
    expect((await api('post', '/shop/support-requests', t.agent).send({ message: 'x' })).status).toBe(403);
    expect((await api('post', '/agent/support-requests', t.shop).send({ message: 'x' })).status).toBe(403);

    const fromShop = await api('post', '/shop/support-requests', t.shop).send({ message: 'SR shop: printer stuck' });
    expect(fromShop.status).toBe(201);
    const fromAgent = await api('post', '/agent/support-requests', t.agent).send({ message: 'SR agent: payout?' });
    expect(fromAgent.status).toBe(201);

    // stored without a customer: never filed under the customer who has the same number
    const rows = await db('support_requests').whereIn('id', [fromShop.body.data.id, fromAgent.body.data.id]);
    expect(rows.map((r) => Number(r.user_id))).toEqual([0, 0]);

    const mine = await api('get', '/shop/support-requests', t.shop);
    expect(mine.body.data).toEqual([
      expect.objectContaining({ id: fromShop.body.data.id, message: 'SR shop: printer stuck', read: false }),
    ]);
    expect((await api('get', '/agent/support-requests', t.agent)).body.data).toEqual([
      expect.objectContaining({ id: fromAgent.body.data.id, message: 'SR agent: payout?', read: false }),
    ]);

    const shops = await api('get', '/admin/support-requests?sender=shop&limit=100');
    expect(shops.status).toBe(200);
    expect(shops.body.data).toContainEqual(
      expect.objectContaining({
        id: fromShop.body.data.id,
        customerName: null,
        sender: {
          type: 'shop',
          id: ids.shop,
          name: 'SR Shop (SRQ)',
          mobile: MOBILE,
          code: 'SRQ',
          region: 'SR Test Region',
          area: 'SR Area',
        },
      }),
    );
    expect(shops.body.data.every((r: { sender: { type: string } }) => r.sender.type === 'shop')).toBe(true);
    const agents = await api('get', '/admin/support-requests?sender=agent&limit=100');
    expect(agents.body.data).toContainEqual(
      expect.objectContaining({
        id: fromAgent.body.data.id,
        sender: expect.objectContaining({
          type: 'agent',
          id: ids.agent,
          name: 'SR Support Agent',
          mobile: '6300000096',
        }),
      }),
    );
    expect(agents.body.data.every((r: { sender: object }) => 'code' in r.sender)).toBe(true);
    const customers = await api('get', '/admin/support-requests?sender=customer&limit=20');
    expect(customers.body.data.every((r: { sender: { type: string } }) => r.sender.type === 'customer')).toBe(true);
    expect(
      customers.body.data.every((r: { sender: object }) => 'agentName' in r.sender && 'agentCode' in r.sender),
    ).toBe(true);

    // marking read shows up for the sender
    expect(
      (await api('post', '/admin/support-requests/mark-read').send({ ids: [fromShop.body.data.id] })).body.data,
    ).toEqual({ updated: 1 });
    expect((await api('get', '/shop/support-requests', t.shop)).body.data[0].read).toBe(true);
  });
});
