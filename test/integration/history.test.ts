import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { fixedClock, setClock } from '../../src/common/time.js';
import { env } from '../../src/config/env.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';
import { toCsv } from '../../src/modules/reports/reports.service.js';

/**
 * History, results, notifications and reports. A test customer gets tickets on
 * real draws that already have results: digit draw 3 (result 2224) and Kubera
 * draw 50 (A=6, B=1, …). Expected values follow the PHP formulas by hand.
 */

const app = createApp();
const database = await pingDatabase();
const L = env.LEGACY_PREFIX;
const MOBILE = '6400000001';
let userId = 0;
let token = '';
let adminToken = '';
let agentToken = '';
let kuberaDraw: { draw_date: string; start_time: string; end_time: string } = {
  draw_date: '',
  start_time: '',
  end_time: '',
};
let holdIdsBefore: number[] = [];

const post = (path: string, body: Record<string, unknown>) => request(app).post(`${L}${path}`).type('form').send(body);
const v1 = (path: string, who = token) => request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${who}`);

async function cleanup() {
  const ids = (await db('users').select('id').where('mobileNo', MOBILE)).map((u: { id: number }) => u.id);
  if (!ids.length) return;
  await db('digits_prizeselection').whereIn('user_id', ids).delete();
  await db('kubera_prizeselection').whereIn('user_id', ids).delete();
  await db('notifications').whereIn('user_id', ids.map(String)).delete();
  await db('support_requests').whereIn('user_id', ids).delete();
  await db('api_refresh_tokens').where('subject_type', 'customer').whereIn('subject_id', ids.map(String)).delete();
  await db('users').whereIn('id', ids).delete();
}

afterEach(() => setClock(null));

it('writes safe CSV', () => {
  expect(
    toCsv(
      ['a', 'b'],
      [
        ['x,y', '=SUM(1)'],
        [null, 'q"q'],
      ],
    ),
  ).toBe('a,b\r\n"x,y",\'=SUM(1)\r\n,"q""q"\r\n');
  // a negative amount and a lone "-" are not formulas; "-1+2" and "-A1" still are
  expect(toCsv(['n'], [['-120.00'], ['-'], ['-1+2'], ['-A1']])).toBe("n\r\n-120.00\r\n-\r\n'-1+2\r\n'-A1\r\n");
});

describe.skipIf(!database.ok)('history, results and reports', () => {
  beforeAll(async () => {
    await cleanup();
    holdIdsBefore = (await db('hold_bids').select('id')).map((h: { id: number }) => h.id);
    userId = Number(
      (
        await db('users').insert({
          user_name: 'History Test',
          mobileNo: MOBILE,
          amount: 0,
          wallet: 0,
          agent_id: null,
          profileImage: '',
          updated_at: '',
        })
      )[0],
    );
    const line = (
      type: string,
      position: string,
      number: string,
      count: number,
      winning: number,
      ids: { d3?: number; d4?: number } = {},
    ) => ({
      user_id: userId,
      ticket_id: 3,
      draw_no: '3170112025000',
      game_type: type,
      selected_position: position,
      number,
      count,
      amount: '13.00',
      winning_amount: winning,
      '3d_id': ids.d3 ?? null,
      '4d_id': ids.d4 ?? null,
      created_at: '2025-11-16 10:00:00',
    });
    await db('digits_prizeselection').insert([
      line('1D', 'A', '2', 2, 200),
      line('1D', 'B', '9', 1, 0),
      line('2D', 'BC', '24', 1, 1000),
      line('3D', 'ABC', '224', 2, 60000, { d3: 9 }),
      line('4D', 'ABCD', '2224', 1, 100000, { d4: 8 }),
    ]);
    kuberaDraw = await db('kubera_lotterygames').where('id', 50).first();
    await db('kubera_prizeselection').insert([
      {
        user_id: userId,
        ticket_id: 0,
        draw_no: '',
        game_id: '50',
        game_type: 'kubera',
        selected_position: 'A',
        number: '6',
        count: 2,
        amount: '26.00',
        winning_amount: 200,
        created_at: `${kuberaDraw.draw_date} ${kuberaDraw.start_time}`,
      },
      {
        user_id: userId,
        ticket_id: 0,
        draw_no: '',
        game_id: '50',
        game_type: 'kubera',
        selected_position: 'B',
        number: '9',
        count: 1,
        amount: '13.00',
        winning_amount: 0,
        created_at: `${kuberaDraw.draw_date} ${kuberaDraw.start_time}`,
      },
    ]);
    await db('notifications').insert([
      { user_id: String(userId), title: 'Hello', message: 'First', read_status: 0, sent_date: '2026-11-01 10:00:00' },
      { user_id: String(userId), title: 'Again', message: 'Second', read_status: 0, sent_date: '2026-11-02 10:00:00' },
    ]);
    token = (await issueTokens({ type: 'customer', id: userId, role: 'customer' })).accessToken;
    adminToken = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    agentToken = (await issueTokens({ type: 'agent', id: 8, role: 'agent' })).accessToken;
  });

  afterAll(async () => {
    await cleanup();
    await db('hold_bids').whereNotIn('id', holdIdsBefore).delete();
    await db('api_refresh_tokens').where({ subject_type: 'admin', subject_id: '1' }).delete();
    await db('api_refresh_tokens').where({ subject_type: 'agent', subject_id: '8' }).delete();
    await db.destroy();
  });

  // -------------------------------------------------------------------------
  describe('legacy ticket history', () => {
    it('get_my_lotteries lists the draws with PHP shapes', async () => {
      expect((await post('/get_my_lotteries', {})).body).toEqual({ status: 0, message: 'User ID is required' });
      expect((await post('/get_my_lotteries', { user_id: 99999999 })).body).toEqual([]);
      const res = await post('/get_my_lotteries', { user_id: userId });
      expect(res.body).toMatchObject({ status: 1, message: 'Success' });
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]).toMatchObject({
        categoryName: '3 Digit',
        category_id: '1',
        ticket_id: '3',
        game: { id: '3' },
      });
    });

    it('get_my_digits_lotteries_new reproduces PHP (incl. count x winning_amount display quirk)', async () => {
      expect((await post('/get_my_digits_lotteries_new', { user_id: userId, ticket_id: 99999 })).body).toEqual({
        status: false,
        message: 'No selections found',
      });
      const res = await post('/get_my_digits_lotteries_new', { user_id: userId, ticket_id: 3 });
      expect(res.body.drawnNo).toBe('2224');
      expect(res.body.prizeSelections.Numbers['1D']).toEqual({
        A: [{ number: '2', count: 2, amount: 13, winning_amount: 200 }],
        B: [{ number: '9', count: 1, amount: 13, winning_amount: 0 }],
      });
      expect(res.body.prizeSelections.Numbers['4D']).toBeUndefined(); // PHP ignores 4D here
      expect(res.body.result['1D']).toMatchObject({ matchedNumbers: ['2'], totalAmountWon: 400, position: 'A' });
      expect(res.body.result['2D']).toMatchObject({ totalAmountWon: 1000, position: 'BC' });
      expect(res.body.result['3D']).toMatchObject({ matchedNumbers: ['224'], totalAmountWon: 120000 });
      expect(res.body.result.grandTotal).toBe(121400);
    });

    it('get_my_digits_lotteries_last reproduces PHP (tiers, price = amount / count)', async () => {
      const res = await post('/get_my_digits_lotteries_last', { user_id: userId, ticket_id: 3 });
      const { result, prizeSelections } = res.body;
      expect(prizeSelections.Numbers['1D'].A[0]).toEqual({ number: '2', count: 2, price: 6.5, winning_amount: 200 });
      expect(result['1D']).toMatchObject({ totalAmountWon: 200, position: 'A' });
      expect(result['1D'].prizeCalculation).toHaveLength(2); // unmatched 1D lines are listed too
      expect(result['2D'].prizeCalculation).toEqual([
        { number: '24', count: 1, price: 13, winning2D: 1000, matched: true, matchedPosition: 'BC', total: 1000 },
      ]);
      expect(result['3D'].prizeCalculation[0]).toMatchObject({ matchedPosition: 'ABC', total: 120000 });
      expect(result['4D'].prizeCalculation[0]).toMatchObject({ matchedPosition: 'ABCD', total: 100000 });
      expect(result.grandTotal).toBe(221200);
    });

    it('get_my_state_lotteries2 finds no state lines on a digit draw', async () => {
      const res = await post('/get_my_state_lotteries2', { user_id: userId, ticket_id: 3 });
      expect(res.body).toMatchObject({ status: true, drawnNo: '2224', result: { grandTotal: 0 } });
    });
  });

  describe('legacy Kubera history', () => {
    it('all tickets: Won / Lost per position, grouped by purchase date', async () => {
      setClock(fixedClock('2026-11-06 12:00:00'));
      const res = await post('/get_kubera_all_tickets', { user_id: userId });
      expect(res.body.status).toBe(true);
      const rows = res.body.results.flatMap((g: { data: unknown[] }) => g.data);
      expect(
        rows.map((r: { selected_position: string; status: string }) => [r.selected_position, r.status]).sort(),
      ).toEqual([
        ['A', 'Won'],
        ['B', 'Lost'],
      ]);
      expect(rows[0]).toMatchObject({
        total_amount: expect.any(String),
        game_start_time: expect.stringMatching(/(AM|PM)$/),
      });
    });

    it('winning and today tickets on the draw day', async () => {
      setClock(fixedClock(`${kuberaDraw.draw_date} 23:00:00`));
      const winning = await post('/get_kubera_winning_tickets', { user_id: userId });
      expect(winning.body.results[0].data).toEqual([
        expect.objectContaining({ selected_position: 'A', number: '6', status: 'Won' }),
      ]);
      const todayRes = await post('/get_kubera_today_tickets', { user_id: userId });
      expect(todayRes.body.results[0]).toMatchObject({ total_count: 3, total_amount: 39 });
      setClock(fixedClock('2030-01-01 12:00:00'));
      expect((await post('/get_kubera_winning_tickets', { user_id: userId })).body).toEqual({
        status: false,
        message: 'No winnig tickets Found!',
      });
    });

    it('current tickets during booking, and the PHP morning/evening gap', async () => {
      setClock(fixedClock(`${kuberaDraw.draw_date} ${kuberaDraw.start_time.slice(0, 6)}30`));
      const during = await post('/get_kubera_current_tickets', { user_id: userId });
      expect(during.body.results[0].data.every((r: { status: string }) => r.status === 'Pending')).toBe(true);
      setClock(fixedClock(`${kuberaDraw.draw_date} 08:00:00`));
      expect((await post('/get_kubera_current_tickets', { user_id: userId })).body).toEqual({
        status: false,
        message: 'No tickets Found!',
      });
    });
  });

  describe('legacy results, notifications and support', () => {
    it('get_draw_results_by_date', async () => {
      expect((await post('/get_draw_results_by_date', {})).body).toEqual({
        status: false,
        message: 'Date is required',
      });
      expect((await post('/get_draw_results_by_date', { date: '1999-01-01' })).body).toEqual({
        status: false,
        message: 'No results found for the given date',
        data: [],
      });
      const res = await post('/get_draw_results_by_date', { date: '2025-11-17' });
      expect(res.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ number: '2224' })]));
    });

    it('result history reads the unused PHP tables, so it is always empty', async () => {
      expect((await post('/getResultHistory', {})).body).toEqual({
        status: '0',
        message: 'Subcategory ID is required',
      });
      expect((await post('/getResultHistory', { subcategory_id: 999 })).body).toEqual({
        status: '0',
        message: 'Invalid subcategory ID',
      });
      expect((await post('/getResultHistory', { subcategory_id: 6 })).body).toEqual({
        status: '0',
        message: 'No result history found',
      });
      expect((await post('/getStateLotteryResultHistory', { subcategory_id: 6 })).body).toEqual({
        status: '0',
        message: 'No result history found',
      });
    });

    it('notifications: list, count, and mark-read with GET ?user_id (broken in PHP)', async () => {
      const list = await post('/getNotification', { user_id: userId });
      expect(list.body.data.map((n: { title: string }) => n.title)).toEqual(['Hello', 'Again']);
      expect(list.body.data[0]).toMatchObject({ user_id: String(userId), read_status: '0' });
      expect((await post('/get_notification_count', { user_id: userId })).body).toEqual({
        status: '1',
        notification_count: '2',
      });
      const marked = await request(app).get(`${L}/markNotificationsasread?user_id=${userId}`);
      expect(marked.body).toEqual({ status: '1', message: 'Notifications marked as read' });
      expect((await post('/get_notification_count', { user_id: userId })).body.notification_count).toBe('0');
      expect((await post('/getNotification', { user_id: userId })).body).toEqual({
        status: '0',
        message: 'No  notifications found',
      });
    });

    it('submit_support_request keeps the PHP success message', async () => {
      expect((await post('/submit_support_request', { user_id: userId })).body).toEqual({
        status: '0',
        message: 'User ID and message are required',
      });
      expect((await post('/submit_support_request', { user_id: userId, message: 'Help please' })).body).toEqual({
        status: '1',
        message: 'Successfully Logged in',
      });
    });
  });

  // -------------------------------------------------------------------------
  describe('v1 history and results', () => {
    it('summarises my digit draws with stored winnings', async () => {
      const res = await v1('/me/tickets/digits');
      expect(res.body.data).toEqual([
        expect.objectContaining({
          drawId: 3,
          lines: 5,
          tickets: 7,
          spent: '91.00',
          winnings: '161200.00',
          winningNumber: '2224',
          status: 'won',
        }),
      ]);
      expect(res.body.meta).toMatchObject({ total: 1 });
    });

    it('shows one draw with per-line status', async () => {
      const res = await v1('/me/tickets/digits/3');
      expect(res.body.data).toMatchObject({ winningNumber: '2224', totalWinnings: '161200.00' });
      expect(res.body.data.lines.map((l: { status: string }) => l.status)).toEqual([
        'won',
        'lost',
        'won',
        'won',
        'won',
      ]);
      expect((await v1('/me/tickets/digits/99999')).status).toBe(404);
    });

    it('lists Kubera lines by scope', async () => {
      const all = await v1('/me/tickets/kubera');
      expect(all.body.data.map((l: { position: string; status: string }) => [l.position, l.status]).sort()).toEqual([
        ['A', 'won'],
        ['B', 'lost'],
      ]);
      expect((await v1('/me/tickets/kubera?scope=winning')).body.data).toHaveLength(1);
    });

    it('serves results publicly, including real history', async () => {
      const digits = await request(app).get('/api/v1/results/digits?date=2025-11-17');
      expect(digits.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ winningNumber: '2224' })]));
      const kubera = await request(app).get(`/api/v1/results/kubera?date=${kuberaDraw.draw_date}`);
      expect(kubera.body.data.find((d: { drawId: number }) => d.drawId === 50).numbers).toMatchObject({
        A: '6',
        B: '1',
      });
      const history = await request(app).get('/api/v1/results/digits/history?subCategoryId=6&limit=3');
      expect(history.body.data.length).toBeGreaterThan(0);
      expect((await request(app).get('/api/v1/results/digits?date=bad')).status).toBe(422);
    });

    it('handles notifications and support', async () => {
      await db('notifications').insert({
        user_id: String(userId),
        title: 'New',
        message: 'Third',
        read_status: 0,
        sent_date: '2026-11-03 10:00:00',
      });
      expect((await v1('/me/notifications/unread-count')).body.data).toEqual({ count: 1 });
      expect((await v1('/me/notifications')).body.data[0]).toMatchObject({ title: 'New' });
      const read = await request(app).post('/api/v1/me/notifications/read-all').set('Authorization', `Bearer ${token}`);
      expect(read.body.data.updated).toBe(1);
      const support = await request(app)
        .post('/api/v1/me/support-requests')
        .set('Authorization', `Bearer ${token}`)
        .send({ message: 'Hi' });
      expect(support.status).toBe(201);
    });
  });

  // -------------------------------------------------------------------------
  describe('reports', () => {
    it('admin and agent dashboards', async () => {
      expect((await v1('/admin/dashboard')).status).toBe(403);
      const admin = await v1('/admin/dashboard', adminToken);
      expect(admin.body.data).toEqual(
        expect.objectContaining({
          users: expect.any(Number),
          draws: expect.any(Number),
          earnedToday: expect.any(String),
          pendingDeposits: expect.any(Number),
        }),
      );
      const agent = await v1('/agent/dashboard', agentToken);
      const own = await db('users').where('agent_id', 8).count({ n: '*' }).first();
      expect(agent.body.data.customers).toBe(Number(own?.n));
      // owner 2026-12-11: the agent sees the referral code customers type when they sign up
      const row = await db('agents').where('id', 8).first();
      expect(agent.body.data).toMatchObject({ name: String(row.name).trim(), referralCode: row.referral_code });
    });

    it('bidding report aggregates by number, position and tier', async () => {
      const res = await v1(`/admin/draws/3/bidding?userId=${userId}`, adminToken);
      // a customer filter: only that customer's tickets; hold figures are for the whole draw (null here)
      const own = { customerShop: 0, hold: null, held: null, extra: null };
      const line = (number: string, position: string, typeId: number | null, typeName: string | null, n: number) => ({
        number,
        position,
        typeId,
        typeName,
        count: n,
        customerCount: n,
        shopCount: own.customerShop,
        hold: own.hold,
        ownHold: false, // owner 2026-12-11: a number's own hold (none here)
        held: own.held,
        extra: own.extra,
      });
      expect(res.body.data.lines).toEqual([
        line('2', 'A', null, null, 2),
        // MySQL orders the numbers as text, like PHP: '2224' before '224'
        line('2224', 'ABCD', 7, '4d Diamond', 1),
        line('224', 'ABC', 8, '3D Diamond', 2),
        line('24', 'BC', null, null, 1),
        line('9', 'B', null, null, 1),
      ]);
      const csv = await v1(`/admin/draws/3/bidding.csv?userId=${userId}`, adminToken);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text.split('\r\n')[0]).toBe('number,position,type_id,type_name,count');
    });

    it('holds have no "max = sold" limit and can be updated and removed (HOLD_PLAN.md H2)', async () => {
      const draw = await db('lotterygames').where('id', 3).first();
      const hold = (body: object) =>
        request(app).put('/api/v1/admin/draws/3/holds').set('Authorization', `Bearer ${adminToken}`).send(body);
      if (!(await db('api_hold_lotteries').where('sub_category_id', Number(draw.sub_category)).first())) {
        // holds are used only on Kerala / Dear (H4)
        expect((await hold({ position: 'A', count: 1 })).body.error.code).toBe('HOLDS_NOT_ENABLED');
        return;
      }
      const sold = Number(
        (await db('digits_prizeselection').where({ ticket_id: 3, selected_position: 'A' }).sum({ t: 'count' }).first())
          ?.t,
      );
      expect((await hold({ position: 'A', count: sold + 1 })).body.data).toMatchObject({
        action: 'created',
        count: sold + 1,
      });
      expect((await hold({ position: 'A', count: 2 })).body.data).toMatchObject({ action: 'updated', count: 2 });
      expect((await v1('/admin/draws/3/bidding', adminToken)).body.data.holds).toEqual(
        expect.arrayContaining([expect.objectContaining({ position: 'A', typeId: null, count: 2 })]),
      );
      expect((await hold({ position: 'A', count: 0 })).body.data).toMatchObject({ action: 'removed' });
      expect((await hold({ position: 'ABC', typeId: 8, count: 1 })).body.data.action).toBe('created');
      expect((await hold({ position: 'ABC', typeId: 999, count: 1 })).status).toBe(422);
    });

    it('Kubera bidding per position and number', async () => {
      const res = await v1(`/admin/kubera-draws/50/bidding?userId=${userId}`, adminToken);
      expect(res.body.data.lines).toEqual([
        { position: 'A', number: '6', count: 2, amount: '26.00' },
        { position: 'B', number: '9', count: 1, amount: '13.00' },
      ]);
    });
  });
});
