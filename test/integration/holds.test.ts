import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * HOLD_PLAN.md (owner answers 2026-12-04): holds per number on Kerala / Dear draws.
 * A past Kerala draw and a Shurabi draw are created with customer and shop tickets; the
 * expected values are worked out by hand from the rules:
 * sold − hold = extra per number (H1), no "max = sold" limit (H2), shop tickets count (H3),
 * Kerala / Dear only (H4), the first tickets sold are held (H5); no default hold — the admin
 * enters each hold (2026-12-04).
 */

const app = createApp();
const database = await pingDatabase();
const MOBILE = '6400000077';
const SHOP_ID = 990_000_077; // no shop row is needed: lines are read by draw
const KERALA = 6;
const SHURABI = 8;

let adminToken = '';
let userId = 0;
let drawId = 0;
let shurabiDraw = 0;
let prize1D = 0;

const get = (path: string) => request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`);
const put = (path: string, body: object) =>
  request(app).put(`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`).send(body);

describe.skipIf(!database.ok)('holds per number (Kerala / Dear)', () => {
  beforeAll(async () => {
    const lotteries = await db('ticket_category').whereIn('id', [KERALA, SHURABI]);
    expect(lotteries.map((l: { sub_category: string }) => l.sub_category.trim().toLowerCase()).sort()).toEqual([
      'kerala lottery',
      'shurabi lottery',
    ]);

    const draw = (sub: number) => ({
      category: '1',
      sub_category: String(sub),
      draw_date: '2020-01-05',
      draw_time: '13:00:00',
      start_time: '09:00:00',
      end_time: '12:45:00',
      created_at: '2020-01-05 08:00:00',
    });
    drawId = Number((await db('lotterygames').insert(draw(KERALA)))[0]);
    shurabiDraw = Number((await db('lotterygames').insert(draw(SHURABI)))[0]);
    await db('users').where('mobileNo', MOBILE).delete();
    userId = Number(
      (
        await db('users').insert({
          user_name: 'Hold Test',
          mobileNo: MOBILE,
          amount: 0,
          wallet: 0,
          agent_id: null,
          profileImage: '',
          updated_at: '',
        })
      )[0],
    );
    const line = (ticket: number, type: string, position: string, number: string, count: number, at: string) => ({
      user_id: userId,
      ticket_id: ticket,
      draw_no: '',
      game_type: type,
      selected_position: position,
      number,
      count,
      amount: String(13 * count),
      winning_amount: 0,
      '3d_id': null,
      '4d_id': null,
      created_at: `2020-01-05 ${at}`,
    });
    await db('digits_prizeselection').insert([
      line(drawId, '1D', 'A', '5', 8, '10:00:00'),
      line(drawId, '1D', 'A', '5', 4, '10:05:00'),
      line(drawId, '1D', 'B', '7', 3, '10:06:00'),
      line(drawId, '2D', 'AB', '12', 15, '10:07:00'),
      line(shurabiDraw, '1D', 'A', '5', 20, '10:00:00'),
    ]);
    await db('api_shop_digit_lines').insert({
      bill_id: 0,
      shop_id: SHOP_ID,
      draw_id: drawId,
      game_type: '1D',
      position: 'A',
      number: '5',
      count: 6,
      unit_price: '13.00',
      amount: '78.00',
      created_at: '2020-01-05 10:02:00',
    });
    const admin = await db('3d_lottery')
      .where({ category: String(KERALA), agent_id: 0 })
      .orderBy('id')
      .first();
    prize1D = Number(admin['1D_amount']);
    adminToken = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
  });

  afterAll(async () => {
    await db('hold_bids').whereIn('ticket_id', [drawId, shurabiDraw]).delete();
    await db('digits_prizeselection').whereIn('ticket_id', [drawId, shurabiDraw]).delete();
    await db('api_shop_digit_lines').where('shop_id', SHOP_ID).delete();
    await db('lotterygames').whereIn('id', [drawId, shurabiDraw]).delete();
    await db('users').where('id', userId).delete();
    await db('api_refresh_tokens').where({ subject_type: 'admin', subject_id: '1' }).delete();
    await db.destroy();
  });

  const lineOf = async (position: string) =>
    (await get(`/admin/draws/${drawId}/bidding`)).body.data.lines.find(
      (l: { position: string }) => l.position === position,
    );

  it('bidding counts customer and shop tickets; with no hold entered nothing is extra', async () => {
    const res = await get(`/admin/draws/${drawId}/bidding`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data).toMatchObject({ holdsEnabled: true, holds: [], totalTickets: 36, totalExtra: 0 });
    expect(data.lines).toEqual([
      {
        number: '12',
        position: 'AB',
        typeId: null,
        typeName: null,
        count: 15,
        customerCount: 15,
        shopCount: 0,
        hold: null,
        held: null,
        extra: null,
      },
      {
        number: '5',
        position: 'A',
        typeId: null,
        typeName: null,
        count: 18,
        customerCount: 12,
        shopCount: 6,
        hold: null,
        held: null,
        extra: null,
      },
      {
        number: '7',
        position: 'B',
        typeId: null,
        typeName: null,
        count: 3,
        customerCount: 3,
        shopCount: 0,
        hold: null,
        held: null,
        extra: null,
      },
    ]);
    // a customer filter: only that customer's tickets
    const own = await get(`/admin/draws/${drawId}/bidding?userId=${userId}`);
    expect(own.body.data.lines.find((l: { position: string }) => l.position === 'A')).toMatchObject({
      count: 12,
      shopCount: 0,
      hold: null,
    });
  });

  it('the admin enters holds: above the tickets sold is allowed; the first tickets sold are held', async () => {
    const above = await put(`/admin/draws/${drawId}/holds`, { position: 'A', count: 25 });
    expect(above.status).toBe(200);
    expect(above.body.data).toEqual({ action: 'created', count: 25, sold: 18 });
    // 10: customer 8 (held), shop 6 (2 held, 4 extra), customer 4 (extra)
    expect((await put(`/admin/draws/${drawId}/holds`, { position: 'A', count: 10 })).body.data).toMatchObject({
      action: 'updated',
      count: 10,
    });
    expect(await lineOf('A')).toMatchObject({ hold: 10, held: 10, extra: 8 });
    await put(`/admin/draws/${drawId}/holds`, { position: 'A', count: 15 });
    await put(`/admin/draws/${drawId}/holds`, { position: 'AB', count: 10 });
    expect(await lineOf('A')).toMatchObject({ hold: 15, held: 15, extra: 3 });
    expect(await lineOf('AB')).toMatchObject({ hold: 10, held: 10, extra: 5 });
    expect(await lineOf('B')).toMatchObject({ hold: null, held: null, extra: null });
    const holds = (await get(`/admin/draws/${drawId}/bidding`)).body.data.holds;
    expect(holds).toEqual([
      expect.objectContaining({ position: 'A', typeId: null, count: 15 }),
      expect.objectContaining({ position: 'AB', typeId: null, count: 10 }),
    ]);
  });

  it('the Hold Tickets screen shows the held tickets per number, as the PHP page', async () => {
    const res = await get(`/admin/hold-tickets?drawId=${drawId}`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.lotteries.map((l: { subCategoryId: number }) => l.subCategoryId)).toEqual(
      expect.arrayContaining([KERALA]),
    );
    expect(data.draw).toEqual({
      id: drawId,
      subCategoryId: KERALA,
      lottery: 'kerala lottery',
      drawDate: '2020-01-05',
      drawTime: '13:00:00',
    });
    const oneD = data.sections.find((s: { game: string }) => s.game === '1D');
    expect(oneD).toEqual({
      game: '1D',
      typeId: null,
      typeName: null,
      positions: ['A', 'B', 'C'],
      holds: { A: 15, B: null, C: null },
      rows: [
        {
          number: '5',
          held: { A: 15, B: null, C: null },
          sold: { A: 18, B: null, C: null },
          extra: { A: 3, B: null, C: null },
        },
        {
          number: '7',
          held: { A: null, B: 3, C: null },
          sold: { A: null, B: 3, C: null },
          extra: { A: null, B: 0, C: null },
        },
      ],
    });
    // every 3D / 4D tier of the lottery is listed, so holds can be entered before sales
    const tiers = await db('3d_4d_types').where('category_id', KERALA);
    expect(data.sections.filter((s: { game: string }) => s.game === '3D' || s.game === '4D')).toHaveLength(
      tiers.length,
    );

    // no date needed: a lottery alone opens on one of its draws
    const current = await get(`/admin/hold-tickets?subCategoryId=${KERALA}`);
    expect(current.status).toBe(200);
    expect(Array.isArray(current.body.data.draws)).toBe(true);

    const csv = await get(`/admin/draws/${drawId}/hold-tickets.csv`);
    expect(csv.headers['content-disposition']).toContain('hold_tickets_2020-01-05_13-00-00.csv');
    expect(csv.text.split('\r\n')).toEqual([
      'Subcategory,kerala lottery',
      'Draw Date,\t2020-01-05',
      'Draw Time,\t01:00 PM',
      '',
      '1D - Hold Numbers',
      'Number,A-Count (Hold - 15),B-Count (Hold - 0),C-Count (Hold - 0)',
      '\t5,\t15,\tNil,\tNil',
      '\t7,\tNil,\t3,\tNil',
      '',
      '2D - Hold Numbers',
      'Number,AB-Count (Hold - 10),BC-Count (Hold - 0),AC-Count (Hold - 0)',
      '\t12,\t10,\tNil,\tNil',
      '',
      '',
    ]);
  });

  it('extra tickets per number, as the PHP CSV (positions without a hold: Nil)', async () => {
    const res = await get(`/admin/draws/${drawId}/extra-tickets`);
    expect(res.body.data.sections).toEqual([
      {
        game: '1D',
        typeId: null,
        typeName: null,
        positions: ['A', 'B', 'C'],
        rows: [{ number: '5', extra: { A: 3, B: null, C: null } }],
      },
      {
        game: '2D',
        typeId: null,
        typeName: null,
        positions: ['AB', 'BC', 'AC'],
        rows: [{ number: '12', extra: { AB: 5, BC: null, AC: null } }],
      },
    ]);
    expect(res.body.data.totalExtra).toBe(8);
    const csv = await get(`/admin/draws/${drawId}/extra-tickets.csv`);
    expect(csv.headers['content-disposition']).toContain('extra_tickets_2020-01-05_13-00-00.csv');
    expect(csv.text.split('\r\n').slice(4, 7)).toEqual([
      '1D - Extra Ticket Numbers',
      'Number,A-Count,B-Count,C-Count',
      '\t5,\t3,\tNil,\tNil',
    ]);
  });

  it('Check Winning splits the payout into held and extra', async () => {
    // 0572: A = 5 (18 tickets, hold 15 → 3 extra), B = 7 (3 tickets, no hold: all kept)
    const res = await get(`/admin/draws/${drawId}/check-winning?number=0572`);
    expect(res.status).toBe(200);
    const p = (n: number) => (n * prize1D).toFixed(2);
    expect(res.body.data).toMatchObject({
      number: '0572',
      holdsEnabled: true,
      total: p(21),
      held: p(18),
      extra: p(3),
      customers: p(15),
      shops: p(6),
      games: [{ game: '1D', typeId: null, typeName: null, winningTickets: 21, total: p(21), held: p(18), extra: p(3) }],
    });
    expect((await get(`/admin/draws/${drawId}/check-winning?number=57`)).status).toBe(422);
  });

  it('0 removes a hold: that position has no extra again', async () => {
    expect((await put(`/admin/draws/${drawId}/holds`, { position: 'A', count: 0 })).body.data.action).toBe('removed');
    expect(await lineOf('A')).toMatchObject({ hold: null, extra: null });
  });

  it('holds are not used on other lotteries (Shurabi)', async () => {
    const res = await put(`/admin/draws/${shurabiDraw}/holds`, { position: 'A', count: 5 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('HOLDS_NOT_ENABLED');
    const bidding = await get(`/admin/draws/${shurabiDraw}/bidding`);
    expect(bidding.body.data).toMatchObject({ holdsEnabled: false, holds: [], totalExtra: null });
    expect(bidding.body.data.lines[0]).toMatchObject({ count: 20, hold: null, extra: null });
    expect((await get(`/admin/draws/${shurabiDraw}/extra-tickets`)).body.data.sections).toEqual([]);
    expect((await get(`/admin/hold-tickets?drawId=${shurabiDraw}`)).status).toBe(422);
  });
});
