import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Endpoints no other test file calls (mostly secondary admin edits and system
 * routes). Every call works on temporary rows created here and removed afterwards,
 * or only reads. Also gives the API reference a real example for each of them.
 */

const app = createApp();
const database = await pingDatabase();
const CATEGORY = 'Coverage Test Lottery';
const AGENT_USERNAME = 'coveragetestagent';
const MOBILE = '6300000081';
const KUBERA_DATE = '2099-03-01';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

const t = { admin: '', agent: '', customer: '' };
const ids = { category: 0, type: 0, agent: 0, customer: 0, kuberaPrice: 0, upi: 0, template: 0, support: 0 };
const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, token = t.admin) =>
  request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const agents = [
    ...new Set([
      ...((await db('agents').where('username', AGENT_USERNAME).pluck('id')) as number[]),
      ...(ids.agent ? [ids.agent] : []),
    ]),
  ];
  if (agents.length) {
    const tables = (await db('3d_lottery').whereIn('agent_id', agents).pluck('id')) as number[];
    await db('3d_price_selections').whereIn('lottery_id', tables.map(String)).delete();
    await db('4d_price_selections').whereIn('lottery_id', tables).delete();
    await db('3d_lottery').whereIn('id', tables).delete();
    await db('agent_commision').whereIn('agent_id', agents).delete();
    await db('agent_commission_kubera').whereIn('agent_id', agents).delete();
    await db('kubera_tickets').whereIn('agent_id', agents).delete();
    await db('api_refresh_tokens').where('subject_type', 'agent').whereIn('subject_id', agents.map(String)).delete();
    await db('agents').whereIn('id', agents).delete();
  }
  const category = await db('ticket_category').where({ category: '1', sub_category: CATEGORY }).first();
  if (category) {
    await db('lotterydigitgames').where('sub_category', String(category.id)).delete();
    await db('3d_4d_types').where('category_id', category.id).delete();
    await db('ticket_category').where('id', category.id).delete();
  }
  const users = (await db('users').where('mobileNo', MOBILE).pluck('id')) as number[];
  if (users.length) {
    await db('notifications').whereIn('user_id', users.map(String)).delete();
    await db('support_requests').whereIn('user_id', users).delete();
    await db('users').whereIn('id', users).delete();
  }
  await db('kubera_lotterygames').where('draw_date', KUBERA_DATE).delete();
  await db('upi_details').where('name', 'Coverage test upi').delete();
}

describe.skipIf(!database.ok)('API coverage (secondary endpoints)', () => {
  beforeAll(async () => {
    await cleanup();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    const [userId] = await db('users').insert({
      user_name: 'Coverage Customer',
      mobileNo: MOBILE,
      amount: '0.00',
      wallet: '0.00',
      agent_id: null,
      profileImage: '',
      updated_at: '',
    });
    ids.customer = Number(userId);
    t.customer = (await issueTokens({ type: 'customer', id: ids.customer, role: 'customer' })).accessToken;
  });

  afterAll(async () => {
    await cleanup();
  });

  it('system routes', async () => {
    expect((await request(app).get('/health')).status).toBe(200);
    expect((await request(app).get('/ready')).status).toBe(200);
    expect((await request(app).get('/metrics')).status).toBe(200); // loopback, no token configured in tests
  });

  it('read-only lists and details', async () => {
    expect((await api('get', '/state-lotteries/6/draws', t.customer)).status).toBeLessThan(500);
    expect((await api('get', '/me/withdrawals', t.customer)).status).toBe(200);
    expect((await api('get', '/admin/withdrawals')).status).toBe(200);
    expect((await api('get', '/admin/game-types?subCategoryId=7')).status).toBe(200);
    expect((await api('get', '/admin/kubera-prices?agentId=0')).status).toBe(200);
    expect((await api('get', `/admin/users/${ids.customer}`)).status).toBe(200);
    expect((await api('get', '/admin/transactions?limit=2')).status).toBe(200);
    expect((await api('get', '/admin/payment-accounts')).status).toBe(200);
    expect((await api('get', '/admin/draw-templates?subCategoryId=7')).status).toBe(200);
  });

  it('category, game type and draw template edits', async () => {
    ids.category = (await api('post', '/admin/categories').send({ kind: 'digits', name: CATEGORY })).body.data.id;
    expect((await api('patch', `/admin/categories/${ids.category}`).send({ name: `${CATEGORY}` })).status).toBe(200);
    ids.type = (
      await api('post', '/admin/game-types').send({ subCategoryId: ids.category, gameType: '3D', name: 'Coverage 3D' })
    ).body.data.id;
    expect((await api('patch', `/admin/game-types/${ids.type}`).send({ name: 'Coverage 3D Gold' })).status).toBe(200);
    ids.template = (
      await api('post', '/admin/draw-templates').send({
        subCategoryId: ids.category,
        startDate: '2099-01-01',
        startTime: '08:00',
        endTime: '12:55',
        drawTime: '13:00',
      })
    ).body.data.id;
    expect((await api('delete', `/admin/draw-templates/${ids.template}`)).status).toBe(200);
  });

  it('agent edits, commissions, Kubera prices and agent self-service', async () => {
    const created = await api('post', '/admin/agents').send({
      name: 'Coverage Agent',
      phone: '9990002221',
      email: 'coverage.agent@example.com',
      username: AGENT_USERNAME,
      password: 'secret99',
    });
    ids.agent = created.body.data.id;
    t.agent = (await issueTokens({ type: 'agent', id: ids.agent, role: 'agent' })).accessToken;
    expect((await api('get', `/admin/agents/${ids.agent}`)).status).toBe(200);
    expect((await api('patch', `/admin/agents/${ids.agent}`).send({ name: 'Coverage Agent Two' })).status).toBe(200);

    const kubera = await api('post', '/admin/kubera-prices').send({
      subCategoryId: 2,
      agentId: ids.agent,
      ticketName: 'A-J',
      price: '14',
      winAmount: '150',
    });
    expect(kubera.status).toBe(201);
    ids.kuberaPrice = kubera.body.data.id;
    expect((await api('patch', `/admin/kubera-prices/${ids.kuberaPrice}`).send({ price: '15' })).status).toBe(200);
    expect((await api('get', '/agent/kubera-prices', t.agent)).body.data).toHaveLength(1);
    // the agent's own prize amount is not what is paid (the admin prize is), so it may change
    expect(
      (await api('patch', `/agent/kubera-prices/${ids.kuberaPrice}`, t.agent).send({ winAmount: '160' })).status,
    ).toBe(200);
    // plan P2 / D3: a price that makes the admin prize pay back more than 70 % is refused (₹100 on ₹13 = 76.9 %)
    expect((await api('patch', `/agent/kubera-prices/${ids.kuberaPrice}`, t.agent).send({ price: '13' })).status).toBe(
      422,
    );

    const tables = (await api('get', '/agent/price-tables', t.agent)).body.data;
    const dear = tables.find((x: { subCategoryId: number }) => x.subCategoryId === 7);
    expect((await api('get', `/agent/price-tables/${dear.id}`, t.agent)).status).toBe(200);
    await api('put', `/admin/agents/${ids.agent}/commissions/digits/7`).send({
      com1d: '1',
      com2d: '2',
      tiers3d: [{ priceSelectionId: dear.tiers3d[0].id, ticketCom: '3', winAbcCom: 10 }],
    });
    await api('put', `/admin/agents/${ids.agent}/commissions/kubera/2`).send({
      ticketCommission: '2',
      winCommission: '5',
    });
    expect((await api('get', `/admin/agents/${ids.agent}/commissions`)).body.data.digits).toHaveLength(1);
    expect((await api('get', '/agent/commissions', t.agent)).status).toBe(200);
    expect((await api('delete', `/admin/agents/${ids.agent}/commissions/digits/7`)).status).toBe(200);
    expect((await api('delete', `/admin/agents/${ids.agent}/commissions/kubera/2`)).status).toBe(200);
    expect((await api('delete', `/admin/kubera-prices/${ids.kuberaPrice}`)).status).toBe(200);
  });

  it('payment account, notification and support edits', async () => {
    const upi = await api('post', '/admin/payment-accounts')
      .field('name', 'Coverage test upi')
      .field('upiId', 'coverage@okaxis')
      .field('timeSlot', '06:00 AM - 09:00 AM')
      .attach('qrCode', PNG, 'qr.png');
    ids.upi = upi.body.data.id;
    expect(
      (await api('patch', `/admin/payment-accounts/${ids.upi}`).field('timeSlot', '09:00 AM - 12:00 PM')).status,
    ).toBe(200);
    await api('delete', `/admin/payment-accounts/${ids.upi}`);
    await db('upi_details').where('id', ids.upi).delete();

    await api('post', '/admin/notifications').send({ title: 'Coverage', message: 'Hello', userId: ids.customer });
    const note = await db('notifications').where('user_id', String(ids.customer)).first();
    expect((await api('patch', `/admin/notifications/${note.id}`).send({ message: 'Hello again' })).status).toBe(200);

    const [supportId] = await db('support_requests').insert({
      user_id: ids.customer,
      message: 'Coverage question',
      created_at: '2099-01-01 00:00:00',
      is_read: '0',
    });
    const read = await api('post', '/admin/support-requests/mark-read').send({ ids: [Number(supportId)] });
    expect(read.body.data.updated).toBe(1);
  });

  it('Kubera draw edits', async () => {
    await api('post', '/admin/kubera-draws/generate').send({ date: KUBERA_DATE });
    const draws = (await db('kubera_lotterygames').where('draw_date', KUBERA_DATE).orderBy('id')) as { id: number }[];
    expect((await api('patch', `/admin/kubera-draws/${draws[0]!.id}`).send({ endTime: '09:55' })).status).toBe(200);
    expect((await api('delete', `/admin/kubera-draws/${draws[1]!.id}`)).status).toBe(200);
  });
});
