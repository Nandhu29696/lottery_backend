import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { cache } from '../../src/common/cache.js';
import { money } from '../../src/common/money.js';
import { fixedClock, setClock } from '../../src/common/time.js';
import { env } from '../../src/config/env.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Purchases against the imported dump with temporary customers.
 *  - Dear lottery (sub-category 7), draw 1722, booking 08:00-12:55 on 2026-10-30.
 *    Admin prices: 1D 13, 2D 13, 3D tier 9 = 70, tier 10 = 35, 4D tier 8 = 25.
 *  - Agent 3 has no own price table, commission rules 1D 5, 2D 10, 3D(9/10) 5, 4D(8) 5, Kubera 2.00.
 *  - Kubera draw 4518 (2026-10-30 10:20, booking closes 10:17), admin price 13.
 * Everything created is removed afterwards; admin earnings and agent 3 totals are restored.
 */

const app = createApp();
const database = await pingDatabase();
const L = env.LEGACY_PREFIX;
const MOBILES = { plain: '6100000001', agent: '6100000002', race: '6100000003', poor: '6100000004' };
const ids: Record<keyof typeof MOBILES, number> = { plain: 0, agent: 0, race: 0, poor: 0 };
const tokens: Partial<Record<keyof typeof MOBILES, string>> = {};
const AGENT_SALE_KEY = `agent-sale-${randomUUID()}`;
const AGENT_KUBERA_SALE_KEY = `agent-kubera-sale-${randomUUID()}`;
let agentToken = '';
let agentRefreshHash = '';
let adminEarnedBefore = '0';
let agent3TotalsBefore: Record<string, unknown> | undefined;

const at = (time: string) => {
  setClock(fixedClock(time));
  cache.clear();
};
const wallet = async (id: number) => (await db('users').select('wallet').where('id', id).first()).wallet as string;
const setWallet = (id: number, value: string) => db('users').where('id', id).update({ wallet: value });
const adminEarned = async () =>
  (await db('admin').select('Earned_amount').where('id', 1).first()).Earned_amount as string;
const v1 = (path: string, user: keyof typeof MOBILES, body: object, key: string | null = randomUUID()) => {
  const req = request(app).post(`/api/v1${path}`).set('Authorization', `Bearer ${tokens[user]}`);
  if (key) req.set('Idempotency-Key', key);
  return req.send(body);
};
const agentV1 = (path: string, body: object, key: string) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', `Bearer ${agentToken}`)
    .set('Idempotency-Key', key)
    .send(body);
const legacyDigits = (body: object) => request(app).post(`${L}/submitdigitsPrizeSelection_new`).send(body);
const legacyKubera = (body: object) => request(app).post(`${L}/add_kubera_tickets`).send(body);

async function cleanup() {
  const users = await db('users').select('id').whereIn('mobileNo', Object.values(MOBILES));
  const userIds = users.map((u: { id: number }) => u.id);
  if (userIds.length) {
    await db('digits_prizeselection').whereIn('user_id', userIds).delete();
    await db('kubera_prizeselection').whereIn('user_id', userIds).delete();
    await db('agent_commission_earned').whereIn('user_id', userIds).delete();
    await db('transactions').whereIn('user_name', userIds.map(String)).delete();
    await db('api_idempotency_keys')
      .where('subject_type', 'customer')
      .whereIn('subject_id', userIds.map(String))
      .delete();
    await db('api_refresh_tokens')
      .where('subject_type', 'customer')
      .whereIn('subject_id', userIds.map(String))
      .delete();
    await db('users').whereIn('id', userIds).delete();
  }
}

describe.skipIf(!database.ok)('purchases', () => {
  beforeAll(async () => {
    await cleanup();
    adminEarnedBefore = await adminEarned();
    agent3TotalsBefore = await db('commission_earned').where('agent_id', 3).first();
    for (const [key, mobile] of Object.entries(MOBILES) as [keyof typeof MOBILES, string][]) {
      const [id] = await db('users').insert({
        user_name: `Order Test ${key}`,
        mobileNo: mobile,
        amount: 0,
        wallet: '1000.00',
        agent_id: key === 'agent' ? 3 : null,
        profileImage: '',
        updated_at: '',
      });
      ids[key] = Number(id);
      tokens[key] = (await issueTokens({ type: 'customer', id: Number(id), role: 'customer' })).accessToken;
    }
    const agentTokens = await issueTokens({ type: 'agent', id: 3, role: 'agent' });
    agentToken = agentTokens.accessToken;
    agentRefreshHash = createHash('sha256').update(agentTokens.refreshToken).digest('hex');
  });

  beforeEach(async () => {
    for (const id of Object.values(ids)) await setWallet(id, '1000.00');
  });
  afterEach(() => setClock(null));

  afterAll(async () => {
    await cleanup();
    await db('api_idempotency_keys')
      .where({
        subject_type: 'agent',
        subject_id: '3',
        endpoint: 'agent.sales.digits',
        idem_key: AGENT_SALE_KEY,
      })
      .delete();
    await db('api_idempotency_keys')
      .where({
        subject_type: 'agent',
        subject_id: '3',
        endpoint: 'agent.sales.kubera',
        idem_key: AGENT_KUBERA_SALE_KEY,
      })
      .delete();
    if (agentRefreshHash) await db('api_refresh_tokens').where('token_hash', agentRefreshHash).delete();
    await db('admin').where('id', 1).update({ Earned_amount: adminEarnedBefore });
    if (agent3TotalsBefore) {
      await db('commission_earned').where('id', agent3TotalsBefore.id).update(agent3TotalsBefore);
    }
    await db.destroy();
  });

  // -------------------------------------------------------------------------
  describe('legacy submitdigitsPrizeSelection_new', () => {
    const payload = (userId: number, total: string, numbers: object) => ({
      userId,
      drawnNo: '1722301020260800',
      ticket_id: '1722',
      total_amount: total,
      prizeSelections: { Numbers: numbers },
    });
    const basket = {
      '1D': { A: [{ number: '5', count: 2, amount: 13 }] },
      '3D': { ABC: [{ number: '123', count: 1, amount: 70, '3d_id': '9' }] },
      '4D': { ABCD: [{ number: '4321', count: 1, amount: 25, '4d_id': '8' }] },
    };

    it('validates like PHP', async () => {
      at('2026-10-30 11:00:00');
      expect((await legacyDigits({})).body).toEqual({ status: false, message: 'Invalid input' });
      expect((await legacyDigits(payload(999999, '13', basket))).body).toEqual({
        status: false,
        message: 'User not found',
      });
      expect((await legacyDigits({ ...payload(ids.plain, '13', basket), ticket_id: '99999999' })).body).toEqual({
        status: false,
        message: 'Ticket not found',
      });
    });

    it('buys tickets: debits the wallet, stores lines, ledger row and admin earnings', async () => {
      at('2026-10-30 11:00:00');
      const earned = await adminEarned();
      const res = await legacyDigits(payload(ids.plain, '121', basket));
      expect(res.body).toEqual({ status: true, message: 'Ticket purchased successfully' });

      expect(await wallet(ids.plain)).toBe('879.00');
      const lines = await db('digits_prizeselection').where('user_id', ids.plain).orderBy('id');
      expect(
        lines.map((l) => [l.game_type, l.selected_position, l.number, l.count, l.amount, l['3d_id'], l['4d_id']]),
      ).toEqual([
        ['1D', 'A', '5', 2, '13.00', null, null],
        ['3D', 'ABC', '123', 1, '70.00', 9, null],
        ['4D', 'ABCD', '4321', 1, '25.00', null, 8],
      ]);
      expect(lines[0].draw_no).toBe('1722301020260800');
      const txn = await db('transactions').where('user_name', String(ids.plain)).first();
      expect(txn).toMatchObject({ transaction_type: 'Ticket Purchase', amount: '121.00', status: 'Completed' });
      expect(
        money(await adminEarned())
          .minus(earned)
          .toFixed(2),
      ).toBe('121.00');
    });

    it('records agent commission exactly like PHP', async () => {
      at('2026-10-30 11:00:00');
      const before = await db('commission_earned').where('agent_id', 3).first();
      expect((await legacyDigits(payload(ids.agent, '121', basket))).body.status).toBe(true);

      const rows = await db('agent_commission_earned').where('user_id', ids.agent).orderBy('id');
      expect(rows.map((r) => [r.game_type, r.ticket_commission, r.category, r.sub_category])).toEqual([
        ['1D', '10.00', 1, 7], // 2 x 1d_com 5
        ['3D', '5.00', 1, 7], // tier 9 rule: 3d_com 5
        ['4D', '5.00', 1, 7], // tier 8 rule: 4d_com 5
      ]);
      const after = await db('commission_earned').where('agent_id', 3).first();
      expect(money(after.commission_earned).minus(before.commission_earned).toFixed(2)).toBe('20.00');
      expect(money(after.total_sales).minus(before.total_sales).toFixed(2)).toBe('121.00');
    });

    it('charges the client total, as PHP does (D3 kept for the current app)', async () => {
      at('2026-10-30 11:00:00');
      expect((await legacyDigits(payload(ids.plain, '50', basket))).body.status).toBe(true);
      expect(await wallet(ids.plain)).toBe('950.00');
    });

    it('sells after booking closed, as PHP does (D5 kept for the current app)', async () => {
      at('2026-10-30 13:00:00');
      expect(
        (await legacyDigits(payload(ids.plain, '13', { '1D': { B: [{ number: '1', count: 1, amount: 13 }] } }))).body
          .status,
      ).toBe(true);
    });

    it('refuses an insufficient balance without touching anything', async () => {
      at('2026-10-30 11:00:00');
      await setWallet(ids.poor, '100.00');
      const res = await legacyDigits(payload(ids.poor, '121', basket));
      expect(res.body).toEqual({ status: false, message: 'Insufficient wallet amount' });
      expect(await wallet(ids.poor)).toBe('100.00');
      expect(await db('digits_prizeselection').where('user_id', ids.poor)).toHaveLength(0);
    });

    it('refuses a basket without lines instead of charging for nothing (D13)', async () => {
      at('2026-10-30 11:00:00');
      const res = await legacyDigits(payload(ids.plain, '13', { '1D': { A: [{ number: '', count: 1, amount: 13 }] } }));
      expect(res.body).toEqual({ status: false, message: 'Invalid input' });
      expect(await wallet(ids.plain)).toBe('1000.00');
    });
  });

  // -------------------------------------------------------------------------
  describe('legacy add_kubera_tickets', () => {
    const body = (userId: number, extra: object = {}) => ({
      userId,
      game_id: 4518,
      selected_position: 'C',
      number: '4',
      count: 3,
      amount: 13,
      ...extra,
    });

    it('buys one position: line stores the line total', async () => {
      at('2026-10-30 10:05:00');
      expect((await legacyKubera(body(ids.plain))).body).toEqual({
        status: true,
        message: 'Ticket purchased successfully!',
      });
      expect(await wallet(ids.plain)).toBe('961.00');
      const line = await db('kubera_prizeselection').where('user_id', ids.plain).first();
      expect(line).toMatchObject({
        game_id: '4518',
        game_type: 'kubera',
        selected_position: 'C',
        number: '4',
        count: 3,
        amount: '39.00',
      });
    });

    it('records Kubera agent commission (count x ticket_commission)', async () => {
      at('2026-10-30 10:05:00');
      expect((await legacyKubera(body(ids.agent))).body.status).toBe(true);
      const row = await db('agent_commission_earned').where({ user_id: ids.agent, game_type: 'kubera' }).first();
      expect(row).toMatchObject({ agent_id: 3, ticket_id: 4518, category: 3, ticket_commission: '6.00' });
    });

    it('validates like PHP', async () => {
      at('2026-10-30 10:05:00');
      expect((await legacyKubera(body(ids.plain, { number: 'x' }))).body).toEqual({
        status: 0,
        message: 'Number must contain only digits',
      });
      expect((await legacyKubera(body(ids.plain, { game_id: 99999999 }))).body).toEqual({
        status: false,
        message: 'No Game Found',
      });
      expect((await legacyKubera(body(999999))).body).toEqual({ status: false, message: 'User not found' });
      await setWallet(ids.poor, '10.00');
      expect((await legacyKubera(body(ids.poor))).body).toEqual({
        status: false,
        message: 'Insufficient wallet balance',
      });
    });

    it('closes at end_time and keeps the PHP time-of-day comparison', async () => {
      at('2026-10-30 10:18:00');
      expect((await legacyKubera(body(ids.plain))).body.message).toBe('The game has ended/Not Started.');
      // PHP quirk: after 19:40 tomorrow's first draw (ends 09:57) is judged by time of day only -> refused.
      at('2026-10-29 19:45:00');
      expect((await legacyKubera(body(ids.plain, { game_id: 4517 }))).body.message).toBe(
        'The game has ended/Not Started.',
      );
    });
  });

  it('legacy state lottery purchase is refused (PHP took money and stored nothing)', async () => {
    const res = await request(app)
      .post(`${L}/submitstatePrizeSelection`)
      .send({ userId: ids.plain, drawnNo: '1', ticket_id: '1712', totalAmount: 30, prizeSelections: { x: {} } });
    expect(res.body).toEqual({ status: false, message: 'State lottery is not available' });
    expect(await wallet(ids.plain)).toBe('1000.00');
  });

  // -------------------------------------------------------------------------
  describe('v1 /orders/digits', () => {
    const order = {
      drawId: 1722,
      lines: [
        { type: '1D', position: 'A', number: '5', count: 2 },
        { type: '2D', position: 'BC', number: '12', count: 1 },
        { type: '3D', position: 'ABC', number: '123', count: 1, priceId: 10 },
        { type: '4D', position: 'ABCD', number: '4321', count: 2, priceId: 8 },
      ],
    };
    // 2x13 + 1x13 + 1x35 + 2x25 = 124

    it('requires a customer token and an Idempotency-Key', async () => {
      expect((await request(app).post('/api/v1/orders/digits').send(order)).status).toBe(401);
      const res = await v1('/orders/digits', 'plain', order, null);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    });

    describe('v1 /agent/sales/digits', () => {
      it('sells only for an assigned customer, debits their wallet, and replays idempotently', async () => {
        at('2026-10-30 11:00:00');
        const body = {
          userId: ids.agent,
          drawId: 1722,
          lines: [{ type: '1D', position: 'A', number: '8', count: 2 }],
          expectedTotal: '26.00',
        };
        const first = await agentV1('/agent/sales/digits', body, AGENT_SALE_KEY);
        expect(first.status).toBe(201);
        expect(first.body.data).toMatchObject({
          drawId: 1722,
          total: '26.00',
          ticketCount: 2,
          wallet: { before: '1000.00', after: '974.00' },
        });
        expect(
          await db('digits_prizeselection').where({ user_id: ids.agent, ticket_id: 1722, number: '8' }),
        ).toHaveLength(1);

        const replay = await agentV1('/agent/sales/digits', body, AGENT_SALE_KEY);
        expect(replay.status).toBe(201);
        expect(replay.headers['idempotent-replayed']).toBe('true');
        expect(await wallet(ids.agent)).toBe('974.00');

        const unassigned = await agentV1(
          '/agent/sales/digits',
          { ...body, userId: ids.plain },
          `agent-sale-${randomUUID()}`,
        );
        expect(unassigned.status).toBe(404);
        expect(await wallet(ids.plain)).toBe('1000.00');
      });
    });

    describe('v1 /agent/sales/kubera', () => {
      it('sells Kubera tickets for an assigned customer and charges their wallet once', async () => {
        at('2026-10-30 10:05:00');
        const body = {
          userId: ids.agent,
          drawId: 4518,
          lines: [{ position: 'A', number: '1', count: 1 }],
          expectedTotal: '13.00',
        };
        // an earlier test (legacy Kubera purchase) already bought on this draw for this customer
        const ticketsOnDraw = () => db('kubera_prizeselection').where({ user_id: ids.agent, game_id: '4518' });
        const before = (await ticketsOnDraw()).length;
        const first = await agentV1('/agent/sales/kubera', body, AGENT_KUBERA_SALE_KEY);
        expect(first.status).toBe(201);
        expect(first.body.data).toMatchObject({
          drawId: 4518,
          total: '13.00',
          ticketCount: 1,
          wallet: { before: '1000.00', after: '987.00' },
        });
        expect(await ticketsOnDraw()).toHaveLength(before + 1);

        const replay = await agentV1('/agent/sales/kubera', body, AGENT_KUBERA_SALE_KEY);
        expect(replay.status).toBe(201);
        expect(replay.headers['idempotent-replayed']).toBe('true');
        expect(await wallet(ids.agent)).toBe('987.00');
        expect(await ticketsOnDraw()).toHaveLength(before + 1);
      });
    });

    it('prices on the server and returns a receipt', async () => {
      at('2026-10-30 11:00:00');
      const res = await v1('/orders/digits', 'plain', { ...order, expectedTotal: '124' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        drawId: 1722,
        drawNo: '1722301020260800',
        total: '124.00',
        ticketCount: 6,
        wallet: { before: '1000.00', after: '876.00' },
      });
      expect(res.body.data.lines[2]).toEqual({
        type: '3D',
        position: 'ABC',
        number: '123',
        count: 1,
        priceId: 10,
        unitPrice: '35.00',
        lineTotal: '35.00',
      });
      expect(await wallet(ids.plain)).toBe('876.00');
    });

    // owner 2026-12-11: the most tickets one number may sell in a draw (customers and shops together)
    it('refuses tickets past a number’s ticket limit, saying how many are left (NUMBER_LIMIT_MODE=enforce)', async () => {
      at('2026-10-30 11:00:00');
      const saved = await db('api_number_limits').where({ sub_category_id: 7 }).whereIn('game', ['1D', '3D']);
      const setLimit = async (game: string, max: number) => {
        await db('api_number_limits').where({ sub_category_id: 7, game }).delete();
        await db('api_number_limits').insert({
          sub_category_id: 7,
          game,
          max_tickets: max,
          updated_at: '2026-10-30 11:00:00',
        });
      };
      const soldOn = async (position: string, number: string) =>
        Number(
          (
            await db('digits_prizeselection')
              .where({ ticket_id: 1722, selected_position: position, number })
              .sum({ n: 'count' })
              .first()
          )?.n ?? 0,
        ) +
        Number(
          (await db('api_shop_digit_lines').where({ draw_id: 1722, position, number }).sum({ n: 'count' }).first())
            ?.n ?? 0,
        );
      const buy = (lines: object[]) => v1('/orders/digits', 'plain', { drawId: 1722, lines });
      env.NUMBER_LIMIT_MODE = 'enforce';
      try {
        // 1D C 9: 3 more tickets allowed (the limit is above what B 9 already has, so B 9 can still sell)
        const soldC = await soldOn('C', '9');
        const limit = Math.max(soldC, await soldOn('B', '9')) + 3;
        await setLimit('1D', limit);
        const leftC = limit - soldC;
        const over = await buy([{ type: '1D', position: 'C', number: '9', count: leftC + 1 }]);
        expect(over.status).toBe(409);
        expect(over.body.error).toMatchObject({
          code: 'NUMBER_LIMIT_REACHED',
          message: `Cannot be purchased: 1D C 9 has only ${leftC} tickets left for this draw (limit ${limit})`,
        });
        expect(over.body.error.details).toEqual([
          expect.objectContaining({ game: '1D', position: 'C', number: '9', ticketsStillAvailable: leftC }),
        ]);
        expect(await wallet(ids.plain)).toBe('1000.00'); // nothing charged
        // another position of the same number has its own limit
        expect((await buy([{ type: '1D', position: 'B', number: '9', count: 1 }])).status).toBe(201);
        // exactly the tickets left are sold; then the number is sold out
        expect((await buy([{ type: '1D', position: 'C', number: '9', count: leftC }])).status).toBe(201);
        const soldOut = await buy([{ type: '1D', position: 'C', number: '9', count: 1 }]);
        expect(soldOut.status).toBe(409);
        expect(soldOut.body.error.details[0]).toMatchObject({ ticketsStillAvailable: 0 });
        // the current app buys through the PHP endpoint: it gets the message like other refusals
        const walletBefore = await wallet(ids.plain);
        const legacy = await legacyDigits({
          userId: ids.plain,
          drawnNo: '1722301020260800',
          ticket_id: '1722',
          total_amount: '13',
          prizeSelections: { Numbers: { '1D': { C: [{ number: '9', count: 1, amount: 13 }] } } },
        });
        expect(legacy.body).toEqual({
          status: false,
          message: `Cannot be purchased: 1D C 9 is sold out for this draw (limit ${limit})`,
        });
        expect(await wallet(ids.plain)).toBe(walletBefore); // nothing charged

        // owner 2026-12-13: each 3D tier has its own limit (123 in Diamond and in Platinum apart)
        const tierOf = async (priceId: number) =>
          db('3d_4d_types')
            .where('id', (await db('3d_price_selections').where('id', priceId).first()).type_id)
            .first();
        const [tierA, tierB] = [await tierOf(10), await tierOf(9)];
        expect(tierA.id).not.toBe(tierB.id);
        const soldOnTier = async (typeId: number) =>
          Number(
            (
              await db('digits_prizeselection as d')
                .join('3d_price_selections as p', 'p.id', 'd.3d_id')
                .where({ 'd.ticket_id': 1722, 'd.selected_position': 'ABC', 'd.number': '987', 'p.type_id': typeId })
                .sum({ n: 'd.count' })
                .first()
            )?.n ?? 0,
          ) +
          Number(
            (
              await db('api_shop_digit_lines as l')
                .join('3d_price_selections as p', 'p.id', 'l.price_id_3d')
                .where({ 'l.draw_id': 1722, 'l.position': 'ABC', 'l.number': '987', 'p.type_id': typeId })
                .sum({ n: 'l.count' })
                .first()
            )?.n ?? 0,
          );
        await db('api_number_limits').where({ sub_category_id: 7, game: '3D' }).delete();
        const limitA = (await soldOnTier(tierA.id)) + 2;
        await db('api_number_limits').insert([
          { sub_category_id: 7, game: '3D', type_id: tierA.id, max_tickets: limitA, updated_at: '2026-10-30 11:00:00' },
          {
            sub_category_id: 7,
            game: '3D',
            type_id: tierB.id,
            max_tickets: (await soldOnTier(tierB.id)) + 5,
            updated_at: '2026-10-30 11:00:00',
          },
        ]);
        expect((await buy([{ type: '3D', position: 'ABC', number: '987', count: 1, priceId: 10 }])).status).toBe(201);
        const sameTier = await buy([{ type: '3D', position: 'ABC', number: '987', count: 2, priceId: 10 }]);
        expect(sameTier.status).toBe(409);
        const name = String(tierA.type_name).trim();
        expect(sameTier.body.error.message).toBe(
          `Cannot be purchased: ${name.toUpperCase().startsWith('3D') ? name : `3D ${name}`} ABC 987 has only 1 ticket left for this draw (limit ${limitA})`,
        );
        expect(sameTier.body.error.details[0]).toMatchObject({ typeId: tierA.id, ticketsStillAvailable: 1 });
        // the other tier has its own limit: still open
        expect((await buy([{ type: '3D', position: 'ABC', number: '987', count: 2, priceId: 9 }])).status).toBe(201);

        // a shared 3D limit (type 0, a lottery without tiers) still counts every tier together
        await db('api_number_limits').where({ sub_category_id: 7, game: '3D' }).delete();
        await setLimit('3D', (await soldOn('ABC', '987')) + 2);
        expect((await buy([{ type: '3D', position: 'ABC', number: '987', count: 1, priceId: 10 }])).status).toBe(201);
        const otherTier = await buy([{ type: '3D', position: 'ABC', number: '987', count: 2, priceId: 9 }]);
        expect(otherTier.status).toBe(409);
        expect(otherTier.body.error.details[0]).toMatchObject({ typeId: null, ticketsStillAvailable: 1 });
      } finally {
        env.NUMBER_LIMIT_MODE = 'off';
        await db('api_number_limits').where({ sub_category_id: 7 }).whereIn('game', ['1D', '3D']).delete();
        if (saved.length) await db('api_number_limits').insert(saved);
      }
      // switched off (the default): the limit is not checked
      expect((await buy([{ type: '1D', position: 'C', number: '9', count: 1 }])).status).toBe(201);
    });

    // owner 2027-01-01: blocked numbers, and numbers that close after n people
    it('refuses blocked numbers, and closes a number for everyone after its number of people', async () => {
      at('2026-10-30 11:00:00');
      await db('api_number_rules').where('sub_category_id', 7).delete();
      const buy = (user: keyof typeof MOBILES, position: string, number: string, count = 1) =>
        v1('/orders/digits', user, {
          drawId: 1722,
          lines: [{ type: `${position.length}D`, position, number, count }],
        });
      const rule = (position: string, number: string, max_buyers: number | null) =>
        db('api_number_rules').insert({
          sub_category_id: 7,
          position,
          number,
          max_buyers,
          updated_at: '2026-10-30 11:00:00',
        });
      const people = async (position: string, number: string) => {
        const c = await db('digits_prizeselection')
          .where({ ticket_id: 1722, selected_position: position, number })
          .countDistinct({ n: 'user_id' })
          .first();
        const s = await db('api_shop_digit_lines')
          .where({ draw_id: 1722, position, number })
          .countDistinct({ n: 'bill_id' })
          .first();
        return Number(c?.n) + Number(s?.n);
      };
      const list = async () =>
        (
          await request(app)
            .get('/api/v1/digit-games/7/blocked-numbers?drawId=1722')
            .set('Authorization', `Bearer ${tokens.plain}`)
        ).body.data;
      try {
        await rule('AB', '12', null);
        const blocked = await buy('plain', 'AB', '12');
        expect(blocked.status).toBe(409);
        expect(blocked.body.error).toMatchObject({
          code: 'NUMBER_BLOCKED',
          message: 'Cannot be purchased: 2D AB 12 is blocked',
        });
        expect(await wallet(ids.plain)).toBe('1000.00'); // nothing charged
        expect((await buy('plain', 'BC', '12')).status).toBe(201); // another board still sells
        // the old app gets the same message
        const old = await legacyDigits({
          userId: ids.plain,
          drawnNo: '1',
          ticket_id: 1722,
          total_amount: 13,
          prizeSelections: { Numbers: { '2D': { AB: [{ number: '12', count: 1, amount: 13 }] } } },
        });
        expect(old.body).toEqual({ status: false, message: 'Cannot be purchased: 2D AB 12 is blocked' });
        // an agent's sale to a customer is refused too
        const sale = await agentV1(
          '/agent/sales/digits',
          { userId: ids.agent, drawId: 1722, lines: [{ type: '2D', position: 'AB', number: '12', count: 1 }] },
          randomUUID(),
        );
        expect(sale.body.error?.code).toBe('NUMBER_BLOCKED');

        // two more people may buy AC 34; many tickets of one person count once
        await rule('AC', '34', (await people('AC', '34')) + 2);
        expect((await buy('plain', 'AC', '34', 5)).status).toBe(201);
        expect((await list()).full).toEqual([]);
        // the last place: two buyers at the same moment, only one gets it
        const both = await Promise.all([buy('agent', 'AC', '34'), buy('race', 'AC', '34')]);
        expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
        const closed = await buy('plain', 'AC', '34');
        expect(closed.status).toBe(409);
        expect(closed.body.error.message).toBe('Cannot be purchased: 2D AC 34 is closed for this draw');
        expect(await list()).toEqual({
          blocked: [{ type: '2D', position: 'AB', number: '12' }],
          full: [{ type: '2D', position: 'AC', number: '34' }],
        });
        // unblocked: sells again
        await db('api_number_rules').where('sub_category_id', 7).delete();
        expect((await buy('plain', 'AB', '12')).status).toBe(201);
      } finally {
        await db('api_number_rules').where('sub_category_id', 7).delete();
      }
    });

    it('replays a retried request instead of charging twice', async () => {
      at('2026-10-30 11:00:00');
      const key = randomUUID();
      const first = await v1('/orders/digits', 'plain', order, key);
      const retry = await v1('/orders/digits', 'plain', order, key);
      expect(retry.status).toBe(201);
      expect(retry.headers['idempotent-replayed']).toBe('true');
      expect(retry.body).toEqual(first.body);
      expect(await wallet(ids.plain)).toBe('876.00');

      const reused = await v1('/orders/digits', 'plain', { ...order, lines: order.lines.slice(0, 1) }, key);
      expect(reused.status).toBe(422);
      expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    });

    it('refuses a changed price, a closed draw and an insufficient balance', async () => {
      at('2026-10-30 11:00:00');
      const changed = await v1('/orders/digits', 'plain', { ...order, expectedTotal: '100' });
      expect(changed.status).toBe(409);
      expect(changed.body.error).toMatchObject({
        code: 'PRICE_CHANGED',
        details: { expected: '100.00', actual: '124.00' },
      });

      await setWallet(ids.poor, '50.00');
      const poor = await v1('/orders/digits', 'poor', order);
      expect(poor.body.error).toMatchObject({
        code: 'INSUFFICIENT_BALANCE',
        details: { required: '124.00', available: '50.00' },
      });

      at('2026-10-30 13:00:00');
      const closed = await v1('/orders/digits', 'plain', order);
      expect(closed.status).toBe(409);
      expect(closed.body.error.code).toBe('BOOKING_CLOSED');
      expect(await wallet(ids.plain)).toBe('1000.00');
    });

    it('validates positions, digit counts and price tiers', async () => {
      at('2026-10-30 11:00:00');
      const bad = async (line: object) =>
        (await v1('/orders/digits', 'plain', { drawId: 1722, lines: [line] })).body.error;
      expect((await bad({ type: '2D', position: 'AD', number: '12', count: 1 })).code).toBe('VALIDATION_FAILED');
      expect((await bad({ type: '1D', position: 'A', number: '12', count: 1 })).code).toBe('VALIDATION_FAILED');
      expect((await bad({ type: '3D', position: 'ABC', number: '123', count: 1 })).code).toBe('VALIDATION_FAILED');
      // tier 7 belongs to Kerala (sub-category 6), not to this Dear draw
      const wrongTier = await bad({ type: '3D', position: 'ABC', number: '123', count: 1, priceId: 7 });
      expect(wrongTier.details).toEqual([
        { path: 'lines.0.priceId', message: 'This price tier is not available for this draw' },
      ]);
      expect((await v1('/orders/digits', 'plain', { drawId: 99999999, lines: order.lines })).status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('v1 /orders/kubera', () => {
    it('buys several positions atomically in one transaction', async () => {
      at('2026-10-30 10:05:00');
      // Start from a clean slate for this customer (earlier tests bought tickets too).
      await db('kubera_prizeselection').where('user_id', ids.agent).delete();
      await db('digits_prizeselection').where('user_id', ids.agent).delete();
      await db('agent_commission_earned').where('user_id', ids.agent).delete();
      await db('transactions').where('user_name', String(ids.agent)).delete();
      const res = await v1('/orders/kubera', 'agent', {
        drawId: 4518,
        lines: [
          { position: 'A', number: '1', count: 2 },
          { position: 'B', number: '2', count: 1 },
          { position: 'J', number: '0', count: 1 },
        ],
        expectedTotal: '52.00',
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ total: '52.00', ticketCount: 4, wallet: { after: '948.00' } });
      expect(await db('kubera_prizeselection').where('user_id', ids.agent)).toHaveLength(3);
      expect(await db('transactions').where('user_name', String(ids.agent))).toHaveLength(1);
      const commission = await db('agent_commission_earned')
        .where({ user_id: ids.agent })
        .sum({ total: 'ticket_commission' })
        .first();
      expect(commission?.total).toBe('8.00'); // 4 tickets x 2.00
    });

    it("sells tomorrow's draw from 19:40 (fixes the PHP evening gap) and closes at end_time", async () => {
      at('2026-10-29 19:45:00');
      const evening = await v1('/orders/kubera', 'plain', {
        drawId: 4517,
        lines: [{ position: 'A', number: '7', count: 1 }],
      });
      expect(evening.status).toBe(201);

      at('2026-10-30 10:18:00');
      const late = await v1('/orders/kubera', 'plain', {
        drawId: 4518,
        lines: [{ position: 'A', number: '7', count: 1 }],
      });
      expect(late.body.error.code).toBe('BOOKING_CLOSED');
    });
  });

  // -------------------------------------------------------------------------
  describe('concurrency (PERF-03/04/05)', () => {
    it('never overspends a wallet under parallel purchases', async () => {
      at('2026-10-30 10:05:00');
      await setWallet(ids.race, '65.00'); // exactly 5 tickets at 13.00
      const earned = await adminEarned();
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          v1('/orders/kubera', 'race', { drawId: 4518, lines: [{ position: 'E', number: '3', count: 1 }] }),
        ),
      );
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 201)).toHaveLength(5);
      expect(results.filter((r) => r.body.error?.code === 'INSUFFICIENT_BALANCE')).toHaveLength(15);
      expect(await wallet(ids.race)).toBe('0.00');
      expect(await db('kubera_prizeselection').where('user_id', ids.race)).toHaveLength(5);
      expect(
        money(await adminEarned())
          .minus(earned)
          .toFixed(2),
      ).toBe('65.00');
    });

    it('charges once when the same request is sent in parallel with one Idempotency-Key', async () => {
      at('2026-10-30 10:05:00');
      await db('kubera_prizeselection').where('user_id', ids.race).delete();
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 6 }, () =>
          v1('/orders/kubera', 'race', { drawId: 4518, lines: [{ position: 'F', number: '1', count: 1 }] }, key),
        ),
      );
      const created = results.filter((r) => r.status === 201);
      expect(created.length).toBeGreaterThanOrEqual(1);
      expect(results.every((r) => r.status === 201 || r.body.error?.code === 'IDEMPOTENCY_IN_PROGRESS')).toBe(true);
      expect(await wallet(ids.race)).toBe('987.00');
      expect(await db('kubera_prizeselection').where('user_id', ids.race)).toHaveLength(1);
    });
  });
});
