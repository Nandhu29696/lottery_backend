import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';
import { fixedClock, setClock } from '../../src/common/time.js';

/**
 * Phase A5: payout preview before declaring a result — same plan as a real
 * declaration, but nothing is written. Own draws dated 2001-03-01, removed afterwards.
 */

const app = createApp();
const database = await pingDatabase();
const DATE = '2001-03-01';
const MOBILE = '6300000041';
const ids = { customer: 0, digit: 0, kubera: 0 };
let token = '';

const api = (url: string, t = token) => request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${t}`);

async function cleanup() {
  const digit = (await db('lotterygames').where({ draw_date: DATE, sub_category: '7' }).pluck('id')) as number[];
  const kubera = (await db('kubera_lotterygames')
    .where({ draw_date: DATE, sub_category: '2' })
    .pluck('id')) as number[];
  if (digit.length) {
    await db('digits_prizeselection').whereIn('ticket_id', digit).delete();
    await db('lotterygames').whereIn('id', digit).delete();
  }
  if (kubera.length) {
    await db('kubera_prizeselection').whereIn('game_id', kubera.map(String)).delete();
    await db('kubera_lotterygames').whereIn('id', kubera).delete();
  }
  await db('users').where('mobileNo', MOBILE).delete();
}

describe.skipIf(!database.ok)('Phase A5: result payout preview', () => {
  beforeAll(async () => {
    await cleanup();
    ids.customer = Number(
      (
        await db('users').insert({
          user_name: 'A5 Preview',
          mobileNo: MOBILE,
          amount: '0.00',
          wallet: '0.00',
          agent_id: null,
          profileImage: '',
          updated_at: '',
        })
      )[0],
    );
    ids.digit = Number(
      (
        await db('lotterygames').insert({
          category: '1',
          sub_category: '7',
          draw_date: DATE,
          start_time: '08:00:00',
          end_time: '12:55:00',
          draw_time: '13:05:00',
          created_at: '2001-02-28 00:05:00',
        })
      )[0],
    );
    ids.kubera = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: DATE,
          draw_time: '10:20:00',
          start_time: '10:00:00',
          end_time: '10:17:00',
          created_at: '2001-02-28 19:40:00',
        })
      )[0],
    );
    await db('digits_prizeselection').insert({
      user_id: ids.customer,
      ticket_id: ids.digit,
      draw_no: `A5${ids.digit}`,
      game_type: '1D',
      selected_position: 'C',
      number: '3',
      count: 2,
      amount: '20.00',
      winning_amount: '0',
      '3d_id': null,
      '4d_id': null,
      created_at: '2001-03-01 09:00:00',
    });
    await db('kubera_prizeselection').insert({
      user_id: ids.customer,
      ticket_id: ids.kubera,
      draw_no: `A5K${ids.kubera}`,
      game_id: String(ids.kubera),
      game_type: 'kubera',
      selected_position: 'A',
      number: '1',
      count: 1,
      amount: '13.00',
      winning_amount: '0',
      created_at: '2001-03-01 10:05:00',
    });
    token = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
  });

  afterAll(async () => {
    await cleanup();
  });

  it('digit preview: the matching line wins, nothing is written', async () => {
    const res = await api(`/admin/draws/${ids.digit}/result/preview?winningNumber=1123`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({
      drawId: ids.digit,
      drawFinished: true,
      resultDeclared: false,
      winningLines: 1,
      totalWinnings: expect.any(String),
      netToCustomers: expect.any(String),
    });
    // owner 2026-12-09: the draw's sales (2 tickets × Rs 20 = Rs 40, not the stored Rs 20) and the payout share
    const d = res.body.data;
    expect(d.sales).toEqual({ customers: '40.00', shops: '0.00', total: '40.00', tickets: 2 });
    expect(d.payoutPercent).toBe(Number(((Number(d.totalPayout) / 40) * 100).toFixed(1)));
    expect(d.leftAfterPayout).toBe((40 - Number(d.totalPayout)).toFixed(2));
    expect(Number(d.totalPayout)).toBeGreaterThan(0);
    const miss = await api(`/admin/draws/${ids.digit}/result/preview?winningNumber=1124`);
    expect(miss.body.data.winningLines).toBe(0);
    expect(miss.body.data).toMatchObject({ payoutPercent: 0, leftAfterPayout: '40.00' });
    expect(await db('draw_results').where('game_name', String(ids.digit)).first()).toBeUndefined();
    const line = await db('digits_prizeselection').where('ticket_id', ids.digit).first();
    expect(Number(line.winning_amount)).toBe(0);
  });

  it('Kubera preview takes the ten digits A–J', async () => {
    const res = await api(`/admin/kubera-draws/${ids.kubera}/result/preview?numbers=1000000000`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({ drawId: ids.kubera, winningLines: 1 });
    expect(res.body.data.sales).toEqual({ customers: '13.00', shops: '0.00', total: '13.00', tickets: 1 });
    expect(await db('kubera_draw_results').where('game_name', String(ids.kubera)).first()).toBeUndefined();
  });

  it('refuses malformed numbers and callers without the permission', async () => {
    expect((await api(`/admin/draws/${ids.digit}/result/preview?winningNumber=12a4`)).status).toBe(422);
    expect((await api(`/admin/draws/${ids.digit}/result/preview?winningNumber=123`)).status).toBe(422);
    expect((await api(`/admin/kubera-draws/${ids.kubera}/result/preview?numbers=123456789`)).status).toBe(422);
    expect((await api('/admin/draws/999999999/result/preview?winningNumber=1234')).status).toBe(404);
    const agent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;
    expect((await api(`/admin/draws/${ids.digit}/result/preview?winningNumber=1123`, agent)).status).toBe(403);
  });

  it('what if this number wins (owner 2026-12-08): works before the draw time, adds shops and totals, records nothing', async () => {
    const checksBefore = Number((await db('api_result_checks').count({ n: '*' }).first())?.n ?? 0);
    setClock(fixedClock(`${DATE} 09:00:00`)); // the digit draw is at 13:05
    try {
      const res = await api(`/admin/draws/${ids.digit}/result/preview?winningNumber=1123`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.data).toMatchObject({
        drawFinished: false,
        winningLines: 1,
        winningUsers: 1,
        ticketLines: expect.any(Number),
        shops: { totalWinnings: expect.any(String), winningLines: 0, largestLine: expect.any(String) },
        totalPayout: res.body.data.totalWinnings,
      });
    } finally {
      setClock(null);
    }
    expect(Number((await db('api_result_checks').count({ n: '*' }).first())?.n ?? 0)).toBe(checksBefore);
    expect(await db('draw_results').where('game_name', String(ids.digit)).first()).toBeUndefined();
  });
});
