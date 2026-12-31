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
const MOBILE_AGENT = '6300000042'; // a customer of agent 8
const SHOP_MOBILE = '6300000043';
const BILL = 'A5PREVIEWZW9';
const ids = { customer: 0, agentCustomer: 0, digit: 0, kubera: 0, shop: 0 };
let token = '';

const api = (url: string, t = token) => request(app).get(`/api/v1${url}`).set('Authorization', `Bearer ${t}`);

async function cleanup() {
  const digit = (await db('lotterygames').where({ draw_date: DATE, sub_category: '7' }).pluck('id')) as number[];
  const kubera = (await db('kubera_lotterygames')
    .where({ draw_date: DATE, sub_category: '2' })
    .pluck('id')) as number[];
  if (digit.length) {
    await db('api_shop_digit_lines').whereIn('draw_id', digit).delete();
    await db('digits_prizeselection').whereIn('ticket_id', digit).delete();
    await db('lotterygames').whereIn('id', digit).delete();
  }
  if (kubera.length) {
    await db('kubera_prizeselection').whereIn('game_id', kubera.map(String)).delete();
    await db('kubera_lotterygames').whereIn('id', kubera).delete();
  }
  await db('api_shop_bills').where('bill_no', BILL).delete();
  await db('api_shops').where('mobile', SHOP_MOBILE).delete();
  await db('users').whereIn('mobileNo', [MOBILE, MOBILE_AGENT]).delete();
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

  it('who would win (owner 2026-12-12): names per agent, per shop and per ticket, records nothing', async () => {
    // a customer of agent 8 and a shop also hold 1D C 3; the shop also holds a losing 1D C 4
    ids.agentCustomer = Number(
      (
        await db('users').insert({
          user_name: 'A5 Agent Customer',
          mobileNo: MOBILE_AGENT,
          amount: '0.00',
          wallet: '0.00',
          agent_id: 8,
          profileImage: '',
          updated_at: '',
        })
      )[0],
    );
    await db('digits_prizeselection').insert({
      user_id: ids.agentCustomer,
      ticket_id: ids.digit,
      draw_no: `A5B${ids.digit}`,
      game_type: '1D',
      selected_position: 'C',
      number: '3',
      count: 1,
      amount: '10.00',
      winning_amount: '0',
      '3d_id': null,
      '4d_id': null,
      created_at: '2001-03-01 09:10:00',
    });
    ids.shop = Number(
      (
        await db('api_shops').insert({
          shop_name: 'A5 Preview Shop',
          mobile: SHOP_MOBILE,
          unique_name: 'ZW9',
          device_id: 'a5dev1',
          region_id: 1,
          area_id: 1,
          status: 1,
        })
      )[0],
    );
    const bill = Number(
      (await db('api_shop_bills').insert({ shop_id: ids.shop, game: 'digits', bill_no: BILL, status: 'sold' }))[0],
    );
    const shopLine = (number: string, count: number) => ({
      bill_id: bill,
      shop_id: ids.shop,
      draw_id: ids.digit,
      game_type: '1D',
      position: 'C',
      number,
      count,
      unit_price: '10.00',
      amount: (10 * count).toFixed(2),
      winning_amount: '0.00',
      created_at: '2001-03-01 09:20:00',
    });
    await db('api_shop_digit_lines').insert([shopLine('3', 4), shopLine('4', 2)]);

    const res = await api(`/admin/draws/${ids.digit}/result/preview/winners?winningNumber=1123`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const d = res.body.data;
    expect(d).toMatchObject({
      drawId: ids.digit,
      value: '1123',
      shopsIncluded: true,
      customers: { lines: 2, people: 2 },
      shops: { lines: 1, shops: 1 },
    });
    // every winning line, the biggest first: the shop's 4 tickets, then the customers'
    expect(d.rows.map((r: { source: string; count: number }) => `${r.source}:${r.count}`)).toEqual([
      'shop:4',
      'customer:2',
      'customer:1',
    ]);
    expect(d.rows[0]).toMatchObject({ shopCode: expect.any(String), billNo: BILL, result: 'won' });
    const agentRow = d.rows.find((r: { customerId: number }) => r.customerId === ids.agentCustomer);
    expect(agentRow.agentName).toEqual(expect.any(String));
    // per agent: agent 8 (1 customer) and no agent (1 customer, 1 shop); per shop: the shop
    const agent8 = await db('agents').where('id', 8).first();
    expect(d.byAgent).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ agentName: agent8.name, customers: 1, shops: 0, lines: 1, tickets: 1 }),
        expect.objectContaining({ agentName: null, customers: 1, shops: 1, lines: 2, tickets: 6 }),
      ]),
    );
    expect(d.byShop).toEqual([
      expect.objectContaining({ shopName: 'A5 Preview Shop', lines: 1, tickets: 4, amount: d.shops.amount }),
    ]);
    // owner 2026-12-13: what was paid for the winning tickets (shop line: 4 × Rs 10)
    expect(d.shops.purchased).toBe('40.00');
    expect(d.byShop[0].purchased).toBe('40.00');
    const paid = (rows: { lineTotal: string }[]) => rows.reduce((m, r) => m + Number(r.lineTotal), 0).toFixed(2);
    expect(d.customers.purchased).toBe(paid(d.rows.filter((r: { source: string }) => r.source === 'customer')));
    expect(Number(d.customers.purchased)).toBeGreaterThan(0);
    const agentsPaid = d.byAgent.reduce((m: number, a: { purchased: string }) => m + Number(a.purchased), 0);
    expect(agentsPaid.toFixed(2)).toBe((Number(d.customers.purchased) + Number(d.shops.purchased)).toFixed(2));
    // owner 2026-12-31: what each one bought in the whole draw, not only the winning tickets
    expect(d.byShop[0].drawPurchased).toBe('60.00'); // 4 winning + 2 other tickets × Rs 10
    const lines = (await db('digits_prizeselection')
      .where('ticket_id', ids.digit)
      .select('user_id', 'count', 'amount')) as {
      user_id: number;
      count: number;
      amount: string;
    }[];
    const boughtBy = (id: number) =>
      lines.filter((l) => l.user_id === id).reduce((m, l) => m + l.count * Number(l.amount), 0);
    expect(d.byCustomer).toHaveLength(2);
    for (const c of d.byCustomer) expect(Number(c.drawPurchased)).toBeCloseTo(boughtBy(c.customerId), 2);
    // the same money as the payout figures
    const figures = (await api(`/admin/draws/${ids.digit}/result/preview?winningNumber=1123`)).body.data;
    expect(d.customers.amount).toBe(figures.totalWinnings);
    expect(d.shops.amount).toBe(figures.shops.totalWinnings);
    // a number nobody holds: empty lists
    const none = (await api(`/admin/draws/${ids.digit}/result/preview/winners?winningNumber=1129`)).body.data;
    expect(none).toMatchObject({ rows: [], byAgent: [], byShop: [], customers: { lines: 0, people: 0 } });
    // nothing written
    expect(await db('draw_results').where('game_name', String(ids.digit)).first()).toBeUndefined();
    expect(
      (await db('digits_prizeselection').where('ticket_id', ids.digit).pluck('winning_amount')).map(Number),
    ).toEqual([0, 0]);
    expect((await db('api_shop_digit_lines').where('draw_id', ids.digit).pluck('winning_amount')).map(Number)).toEqual([
      0, 0,
    ]);

    // Kubera, checks and permission
    const kubera = await api(`/admin/kubera-draws/${ids.kubera}/result/preview/winners?numbers=1000000000`);
    expect(kubera.status, JSON.stringify(kubera.body)).toBe(200);
    expect(kubera.body.data.rows).toHaveLength(1);
    expect(kubera.body.data.customers.people).toBe(1);
    expect((await api(`/admin/draws/${ids.digit}/result/preview/winners?winningNumber=12a4`)).status).toBe(422);
    expect((await api('/admin/draws/999999999/result/preview/winners?winningNumber=1234')).status).toBe(404);
    const agent = (await issueTokens({ type: 'agent', id: 12, role: 'agent' })).accessToken;
    expect((await api(`/admin/draws/${ids.digit}/result/preview/winners?winningNumber=1123`, agent)).status).toBe(403);
  });
});
