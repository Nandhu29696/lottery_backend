import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { today } from '../../src/common/time.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { invalidateAccess } from '../../src/modules/access/access.service.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Phase A4: role dashboards — today's draws work queue, daily trend, money only
 * for dashboard.finance, approvals queue for approvers, agent dashboard.
 * Uses its own draw dated today (sub-category 7, draw time 23:58) and removes it.
 */

const app = createApp();
const database = await pingDatabase();
const STAFF = 'a4testmanager';
const MOBILE = '6300000051';
const t = { superAdmin: '', manager: '', agent: '' };
const ids = { draw: 0, customer: 0, staff: 0 };

const api = (url: string, token = t.superAdmin) =>
  request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`);

async function cleanup() {
  const draws = (await db('lotterygames')
    .where({ draw_date: today(), sub_category: '7', draw_time: '23:58:00' })
    .pluck('id')) as number[];
  if (draws.length) {
    await db('agent_commission_earned').where('category', 1).whereIn('ticket_id', draws).delete();
    await db('digits_prizeselection').whereIn('ticket_id', draws).delete();
    await db('lotterygames').whereIn('id', draws).delete();
  }
  const customers = (await db('users').where('mobileNo', MOBILE).pluck('id')) as number[];
  if (customers.length) await db('api_customer_joins').whereIn('user_id', customers).delete();
  await db('users').where('mobileNo', MOBILE).delete();
  const staff = (await db('api_staff_users').where('username', STAFF).pluck('id')) as number[];
  if (staff.length) {
    await db('api_staff_roles').where('subject_type', 'staff').whereIn('subject_id', staff).delete();
    await db('api_staff_users').whereIn('id', staff).delete();
  }
  invalidateAccess();
}

describe.skipIf(!database.ok)('Phase A4: role dashboards', () => {
  beforeAll(async () => {
    await cleanup();
    ids.customer = Number(
      (
        await db('users').insert({
          user_name: 'A4 Customer',
          mobileNo: MOBILE,
          amount: '0.00',
          wallet: '0.00',
          agent_id: 12,
          profileImage: '',
          updated_at: '',
        })
      )[0],
    );
    ids.draw = Number(
      (
        await db('lotterygames').insert({
          category: '1',
          sub_category: '7',
          draw_date: today(),
          start_time: '23:50:00',
          end_time: '23:55:00',
          draw_time: '23:58:00',
          created_at: `${today()} 00:01:00`,
        })
      )[0],
    );
    await db('digits_prizeselection').insert({
      user_id: ids.customer,
      ticket_id: ids.draw,
      draw_no: `A4${ids.draw}`,
      game_type: '1D',
      selected_position: 'A',
      number: '3',
      count: 5,
      amount: '10.00', // price of one ticket; sales = 5 × 10
      winning_amount: '0',
      '3d_id': null,
      '4d_id': null,
      created_at: `${today()} 09:00:00`,
    });
    ids.staff = Number(
      (
        await db('api_staff_users').insert({
          username: STAFF,
          password_hash: '$2b$04$not.a.real.hash.used.only.for.tokens.in.tests........',
          name: 'A4 Manager',
          status: 'active',
          must_change_password: false,
        })
      )[0],
    );
    const manager = await db('api_roles').where('role_key', 'manager').first();
    await db('api_staff_roles').insert({ subject_type: 'staff', subject_id: ids.staff, role_id: manager.id });

    t.superAdmin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    t.manager = (await issueTokens({ type: 'staff', id: ids.staff, role: 'staff' })).accessToken;
    t.agent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;
  });

  afterAll(async () => {
    await cleanup();
  });

  it("super admin: today's draws with tickets and sales, the daily trend, finance and approvals", async () => {
    const res = await api('/admin/dashboard?days=7');
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.date).toBe(today()); // owner 2026-12-14: the India date the "today" figures are for
    const draw = data.operations.drawsToday.find((d: { drawId: number }) => d.drawId === ids.draw);
    expect(draw).toMatchObject({ kind: 'digits', drawTime: '23:58:00', tickets: 5, sales: '50.00' });
    expect(['upcoming', 'open', 'closed', 'awaiting_result']).toContain(draw.status);

    expect(data.trend.points).toHaveLength(7);
    const todayPoint = data.trend.points.at(-1);
    expect(todayPoint.date).toBe(today());
    expect(todayPoint.digitsTickets).toBeGreaterThanOrEqual(5);
    expect(todayPoint.digitsSales).toEqual(expect.any(String));

    expect(data.finance).toMatchObject({
      commissionPayable: expect.any(String),
      today: { tickets: { digits: expect.any(Number) }, sales: { digits: expect.any(String) } },
    });
    expect(data.approvals).toMatchObject({ pending: expect.any(Number), latest: expect.any(Array) });
    expect(data.users).toEqual(expect.any(Number)); // original flat fields still there
  });

  // owner 2027-01-01: the tile showed expired requests while the Deposits screen had none waiting
  it('pending deposits match the Waiting list; expired requests are counted apart', async () => {
    const finance = async () => (await api('/admin/dashboard')).body.data.finance;
    const listed = async (status: string) =>
      (await api(`/admin/deposits?status=${status}&pageSize=1`)).body.meta.total as number;
    const before = await finance();
    const made: number[] = [];
    const request = async (expires_at: string) => {
      const [id] = await db('recharge_request').insert({
        user_id: ids.customer,
        name: 'A4',
        amount: '300',
        account_id: 0,
        transactionId: `A4-${expires_at}`,
        payment_proof: '',
        is_read: 0,
        status: 0,
        created_at: `${today()} 00:00:00`,
      });
      made.push(Number(id));
      await db('api_deposit_request_settings').insert({ recharge_request_id: id, expires_at });
    };
    try {
      await request('2001-01-01 00:00:00');
      await request('2099-01-01 00:00:00');
      const after = await finance();
      expect(after.pendingDeposits.count).toBe(before.pendingDeposits.count + 1);
      expect(Number(after.pendingDeposits.amount)).toBe(Number(before.pendingDeposits.amount) + 300);
      expect(after.expiredDeposits).toBe(before.expiredDeposits + 1);
      expect(await listed('pending')).toBe(after.pendingDeposits.count);
      expect(await listed('expired')).toBe(after.expiredDeposits);
    } finally {
      await db('api_deposit_request_settings').whereIn('recharge_request_id', made).delete();
      await db('recharge_request').whereIn('id', made).delete();
    }
  });

  it('manager: tickets only — no money in the trend or the draw list, no approvals', async () => {
    const res = await api('/admin/dashboard', t.manager);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.finance).toBeUndefined();
    expect(data.approvals).toBeUndefined();
    expect(data.earnedToday).toBeUndefined();
    expect(data.trend.points).toHaveLength(14); // default period
    expect(data.trend.points[0].digitsSales).toBeUndefined();
    const draw = data.operations.drawsToday.find((d: { drawId: number }) => d.drawId === ids.draw);
    expect(draw.tickets).toBe(5);
    expect(draw.sales).toBeUndefined();
  });

  it('the period must be 7–90 days', async () => {
    expect((await api('/admin/dashboard?days=3')).status).toBe(422);
    expect((await api('/admin/dashboard?days=91')).status).toBe(422);
    expect((await api('/admin/dashboard?days=90')).body.data.trend.points).toHaveLength(90);
  });

  it("agent: commission balance, payouts and the trend of the agent's own customers", async () => {
    const res = await api('/agent/dashboard?days=7', t.agent);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      customers: expect.any(Number),
      commissionBalance: expect.any(String),
      paidOut: expect.any(String),
    });
    const todayPoint = res.body.data.trend.points.at(-1);
    expect(todayPoint.digitsTickets).toBeGreaterThanOrEqual(5); // the test customer belongs to agent 12
    const other = (await issueTokens({ type: 'agent', id: 13, role: 'agent' })).accessToken;
    const otherToday = (await api('/agent/dashboard?days=7', other)).body.data.trend.points.at(-1);
    expect(otherToday.digitsTickets).toBeLessThan(todayPoint.digitsTickets);
  });

  // owner 2026-12-13: new customers this week / month, join dates, commission per draw
  it('agent: new customers this week / month, join date on My customers, commission per draw', async () => {
    const before = (await api('/agent/dashboard?days=7', t.agent)).body.data;
    expect(before.newCustomers).toMatchObject({ since: expect.any(String) }); // recorded from the migration day

    // the admin links the customer to agent 12 again: recorded as joined now
    const patch = (agentId: number | null) =>
      request(app)
        .patch(`/api/v1/admin/users/${ids.customer}`)
        .set('Authorization', `Bearer ${t.superAdmin}`)
        .send({ agentId });
    expect((await patch(13)).status).toBe(200);
    expect(await db('api_customer_joins').where('user_id', ids.customer).first()).toMatchObject({ agent_id: 13 });
    expect((await patch(12)).status).toBe(200);
    const join = await db('api_customer_joins').where('user_id', ids.customer).first();
    expect(join).toMatchObject({ agent_id: 12, signed_up_at: null });

    await db('agent_commission_earned').insert({
      agent_id: 12,
      user_id: ids.customer,
      ticket_id: ids.draw,
      category: 1,
      sub_category: 7,
      game_type: '1D',
      selected_position: 'A',
      number: 3,
      count: 5,
      amount: '0.00',
      '3d_id': '',
      '4d_id': '',
      ticket_commission: '2.50',
      win_commission: '0.40',
      date: today(),
    });
    const data = (await api('/agent/dashboard?days=7', t.agent)).body.data;
    expect(data.newCustomers.week).toBe(before.newCustomers.week + 1);
    expect(data.newCustomers.month).toBe(before.newCustomers.month + 1);
    expect(data.commissionByDraw).toContainEqual({
      kind: 'digits',
      drawId: ids.draw,
      drawDate: today(),
      drawTime: '23:58:00',
      lottery: expect.any(String),
      tickets: 5,
      sales: '50.00',
      ticketCommission: '2.50',
      winCommission: '2.00', // 5 × 0.40
      commission: '4.50',
    });
    // another agent does not see it
    const other = (await issueTokens({ type: 'agent', id: 13, role: 'agent' })).accessToken;
    const otherData = (await api('/agent/dashboard?days=7', other)).body.data;
    expect(otherData.commissionByDraw.find((r: { drawId: number }) => r.drawId === ids.draw)).toBeUndefined();

    const mine = (await api(`/agent/users?search=${MOBILE}`, t.agent)).body.data;
    expect(mine).toEqual([expect.objectContaining({ id: ids.customer, joinedAt: join.agent_linked_at })]);
  });
});
