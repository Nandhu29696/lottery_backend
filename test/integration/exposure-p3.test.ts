import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Plan P3 / R3: what one number can cost in one draw. Runs with
 * EXPOSURE_LIMIT_MODE=enforce and a fixed ₹5,000 cap (1 % of expected sales is far
 * below it), on its own digit draw dated 2001-01-03 with tickets inserted directly;
 * everything is removed afterwards. The app is imported after the settings change.
 */
process.env.EXPOSURE_LIMIT_MODE = 'enforce';
process.env.EXPOSURE_CAP_PERCENT = '1';
process.env.EXPOSURE_CAP_MIN = '5000';

const { createApp } = await import('../../src/app.js');
const { db, pingDatabase } = await import('../../src/db/knex.js');
const { issueTokens } = await import('../../src/modules/auth/tokens.service.js');
const { assertWithinExposure } = await import('../../src/modules/exposure/exposure.service.js');

const app = createApp();
const database = await pingDatabase();
const DATE = '2001-01-03';
const MOBILE = '6300000094';
const t = { admin: '', agent: '' };
const ids = { draw: 0, user: 0 };
let prize1d = 0;

async function cleanup() {
  const draws = (await db('lotterygames').where({ draw_date: DATE, sub_category: '7' }).pluck('id')) as number[];
  if (draws.length) {
    await db('digits_prizeselection').whereIn('ticket_id', draws).delete();
    await db('lotterygames').whereIn('id', draws).delete();
  }
  await db('users').where('mobileNo', MOBILE).delete();
}

const line = (number: string, count: number, game = '1D', position = 'A') => ({ game, position, number, count });

describe.skipIf(!database.ok)('Plan P3: exposure per number', () => {
  beforeAll(async () => {
    await cleanup();
    t.admin = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    const admin = await db('3d_lottery').where({ category: '7', agent_id: 0 }).orderBy('id').first();
    prize1d = Number(admin['1D_amount']);
    ids.user = Number(
      (
        await db('users').insert({
          user_name: 'Exposure Test',
          mobileNo: MOBILE,
          amount: '0.00',
          wallet: '0.00',
          agent_id: null,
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
          draw_date: DATE,
          start_time: '08:00:00',
          end_time: '12:55:00',
          draw_time: '13:05:00',
          created_at: '2001-01-02 00:00:00',
        })
      )[0],
    );
    // 40 tickets on 1D A 5 (₹4,000 at a ₹100 prize) and 5 on 1D B 5
    await db('digits_prizeselection').insert([
      {
        user_id: ids.user,
        ticket_id: ids.draw,
        draw_no: 'x',
        game_type: '1D',
        selected_position: 'A',
        number: '5',
        count: 30,
        amount: '13.00',
        created_at: `${DATE} 09:00:00`,
      },
      {
        user_id: ids.user,
        ticket_id: ids.draw,
        draw_no: 'x',
        game_type: '1D',
        selected_position: 'A',
        number: '5',
        count: 10,
        amount: '13.00',
        created_at: `${DATE} 09:01:00`,
      },
      {
        user_id: ids.user,
        ticket_id: ids.draw,
        draw_no: 'x',
        game_type: '1D',
        selected_position: 'B',
        number: '5',
        count: 5,
        amount: '13.00',
        created_at: `${DATE} 09:02:00`,
      },
    ]);
  });

  afterAll(cleanup);

  it('reports each number’s cost if it wins, against the draw’s cap', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/draws/${ids.draw}/exposure`)
      .set('Authorization', `Bearer ${t.admin}`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data).toMatchObject({ mode: 'enforce', cap: '5000.00', ticketsSoFar: 45, salesSoFar: '585.00' });
    expect(data.rows[0]).toMatchObject({
      game: '1D',
      position: 'A',
      number: '5',
      tickets: 40,
      liability: (40 * prize1d).toFixed(2),
      overCap: 40 * prize1d > 5000,
    });
    expect(data.rows[1]).toMatchObject({ position: 'B', number: '5', tickets: 5 });
  });

  it('refuses an order that would take a number over its cap, saying how many tickets are left', async () => {
    const draw = { id: ids.draw, sub_category: '7' };
    const room = Math.floor((5000 - 40 * prize1d) / prize1d); // tickets still available on 1D A 5
    expect(room).toBeGreaterThan(0);
    const refused = await db
      .transaction((trx) => assertWithinExposure(trx, 'digits', draw, [line('5', room + 1), line('7', 1)]))
      .catch((e: unknown) => e as { statusCode: number; code: string; details: unknown[]; message: string });
    expect(refused).toMatchObject({ statusCode: 409, code: 'NUMBER_LIMIT_REACHED' });
    expect((refused as { details: unknown[] }).details).toEqual([
      expect.objectContaining({ game: '1D', position: 'A', number: '5', ticketsStillAvailable: room }),
    ]);
    // exactly the room left is accepted; other numbers and positions are not affected
    await expect(
      db.transaction((trx) => assertWithinExposure(trx, 'digits', draw, [line('5', room), line('5', 40, '1D', 'B')])),
    ).resolves.toBeUndefined();
  });

  it('an unknown draw is 404 and only staff with results or risk access see the report', async () => {
    const get = (url: string, token: string) =>
      request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`);
    expect((await get('/admin/draws/999999999/exposure', t.admin)).status).toBe(404);
    const agent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;
    expect((await get(`/admin/draws/${ids.draw}/exposure`, agent)).status).toBe(403);
  });
});
