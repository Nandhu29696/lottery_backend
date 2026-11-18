import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { money } from '../../src/common/money.js';
import { fixedClock, setClock } from '../../src/common/time.js';
import { db, pingDatabase } from '../../src/db/knex.js';
import { issueTokens } from '../../src/modules/auth/tokens.service.js';

/**
 * Result declaration + payout against the local DB, on dedicated test draws
 * (so no real customer is paid). Prices are the real Dear lottery (sub 7) tables:
 * 1D 100, 2D 1000, 3D tier 9 = 30000/1000/100, 4D tier 8 = 100000/10000/1000/100,
 * agent 3 win commission: 3D tier 9 ABC 50, 4D tier 8 ABCD 100; Kubera win 100, agent 3 win commission 10.
 */

const app = createApp();
const database = await pingDatabase();
const MOBILES = { plain: '6200000001', agent: '6200000002' };
const users = { plain: 0, agent: 0 };
const draws = { digits: 0, legacy: 0, kubera: 0 };
let adminToken = '';
let customerToken = '';
let agent3Before: Record<string, unknown> | undefined;

const amountOf = async (id: number) => money((await db('users').where('id', id).first()).amount ?? 0);
const digitLine = (
  userId: number,
  drawId: number,
  type: string,
  position: string,
  number: string,
  count: number,
  ids: { d3?: number; d4?: number } = {},
) => ({
  user_id: userId,
  ticket_id: drawId,
  draw_no: 'TEST',
  game_type: type,
  selected_position: position,
  number,
  count,
  amount: '13.00',
  winning_amount: '0.00',
  '3d_id': ids.d3 ?? null,
  '4d_id': ids.d4 ?? null,
  created_at: '2026-10-30 10:00:00',
});
/**
 * Plan P3 / R5: these tests check settlement with chosen numbers, so their lotteries use
 * the OFFICIAL source (digits by default; the test Kubera lottery is switched for the run)
 * and every declaration carries an official reference. The random draw has its own test.
 */
const REFERENCE = 'Test official draw (results.test)';
const api = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object, token = adminToken) => {
  const req = request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);
  const withReference =
    body && ('winningNumber' in body || 'numbers' in body) && !('officialReference' in body)
      ? { ...body, officialReference: REFERENCE }
      : body;
  return withReference ? req.send(withReference) : req;
};
let kuberaSourceAdded = false;

async function cleanup() {
  const ids = (await db('users').select('id').whereIn('mobileNo', Object.values(MOBILES))).map(
    (u: { id: number }) => u.id,
  );
  const testDigitDraws = (
    await db('lotterygames').select('id').where({ sub_category: '7', draw_date: '2099-12-31' })
  ).map((d: { id: number }) => d.id);
  const testKuberaDraws = (
    await db('kubera_lotterygames').select('id').where({ sub_category: '2', draw_date: '2099-12-31' })
  ).map((d: { id: number }) => d.id);
  if (testDigitDraws.length) {
    await db('digits_prizeselection').whereIn('ticket_id', testDigitDraws).delete();
    await db('draw_results').whereIn('game_name', testDigitDraws.map(String)).delete();
    await db('agent_commission_earned').whereIn('ticket_id', testDigitDraws).delete();
    await db('lotterygames').whereIn('id', testDigitDraws).delete();
  }
  if (testKuberaDraws.length) {
    await db('kubera_prizeselection').whereIn('game_id', testKuberaDraws.map(String)).delete();
    await db('kubera_draw_results').whereIn('game_name', testKuberaDraws.map(String)).delete();
    await db('agent_commission_earned').whereIn('ticket_id', testKuberaDraws).delete();
    await db('kubera_lotterygames').whereIn('id', testKuberaDraws).delete();
  }
  const settlements = await db('api_settlements')
    .select('id')
    .where((q) =>
      q
        .where('draw_kind', 'digits')
        .whereIn('draw_id', testDigitDraws)
        .orWhere('draw_kind', 'kubera')
        .whereIn('draw_id', testKuberaDraws),
    );
  if (settlements.length) {
    await db('api_settlement_credits')
      .whereIn(
        'settlement_id',
        settlements.map((s: { id: number }) => s.id),
      )
      .delete();
    await db('api_settlements')
      .whereIn(
        'id',
        settlements.map((s: { id: number }) => s.id),
      )
      .delete();
  }
  if (testDigitDraws.length) {
    await db('api_result_draws').where('draw_kind', 'digits').whereIn('draw_id', testDigitDraws).delete();
  }
  if (testKuberaDraws.length) {
    await db('api_result_draws').where('draw_kind', 'kubera').whereIn('draw_id', testKuberaDraws).delete();
  }
  if (ids.length) {
    await db('api_refresh_tokens').where('subject_type', 'customer').whereIn('subject_id', ids.map(String)).delete();
    await db('users').whereIn('id', ids).delete();
  }
}

describe.skipIf(!database.ok)('results and payouts', () => {
  beforeAll(async () => {
    await cleanup();
    // the test Kubera lottery uses the official source for this run (restored in afterAll)
    if (!(await db('api_result_sources').where({ draw_kind: 'kubera', sub_category_id: 2 }).first())) {
      await db('api_result_sources').insert({
        draw_kind: 'kubera',
        sub_category_id: 2,
        source: 'official',
        updated_by_type: 'system',
        updated_by_id: 'results.test',
      });
      kuberaSourceAdded = true;
    }
    agent3Before = await db('commission_earned').where('agent_id', 3).first();
    for (const [key, mobile] of Object.entries(MOBILES) as ['plain' | 'agent', string][]) {
      const [id] = await db('users').insert({
        user_name: `Result Test ${key}`,
        mobileNo: mobile,
        amount: '500.00',
        wallet: '0.00',
        agent_id: key === 'agent' ? 3 : null,
        profileImage: '',
        updated_at: '',
      });
      users[key] = Number(id);
    }
    const draw = {
      category: '1',
      sub_category: '7',
      draw_date: '2099-12-31',
      start_time: '08:00:00',
      end_time: '12:55:00',
      draw_time: '13:05:00',
      created_at: '2099-12-30 00:05:00',
    };
    draws.digits = Number((await db('lotterygames').insert(draw))[0]);
    draws.legacy = Number((await db('lotterygames').insert({ ...draw, draw_time: '18:05:00' }))[0]);
    draws.kubera = Number(
      (
        await db('kubera_lotterygames').insert({
          category: '3',
          sub_category: '2',
          draw_date: '2099-12-31',
          draw_time: '10:20:00',
          start_time: '10:00:00',
          end_time: '10:17:00',
          created_at: '2099-12-30 19:40:00',
        })
      )[0],
    );

    await db('digits_prizeselection').insert([
      digitLine(users.plain, draws.digits, '1D', 'A', '1', 2),
      digitLine(users.plain, draws.digits, '2D', 'BC', '23', 1),
      digitLine(users.plain, draws.digits, '2D', 'AB', '99', 3),
      digitLine(users.plain, draws.digits, '3D', 'ABC', '923', 1, { d3: 9 }),
      digitLine(users.plain, draws.digits, '4D', 'ABCD', '9993', 1, { d4: 8 }),
      digitLine(users.agent, draws.digits, '3D', 'ABC', '123', 1, { d3: 9 }),
      digitLine(users.agent, draws.digits, '1D', 'C', '3', 1),
      digitLine(users.agent, draws.digits, '4D', 'ABCD', '4123', 2, { d4: 8 }),
      digitLine(users.plain, draws.legacy, '1D', 'A', '1', 1),
    ]);
    // Agent commission rows as the purchase created them (win_commission starts at 0).
    await db('agent_commission_earned').insert([
      {
        agent_id: 3,
        user_id: users.agent,
        ticket_id: draws.digits,
        category: 1,
        sub_category: 7,
        game_type: '3D',
        selected_position: 'ABC',
        number: 123,
        count: 1,
        amount: 0,
        '3d_id': '9',
        '4d_id': '',
        ticket_commission: 5,
        win_commission: 0,
        date: '2099-12-31',
      },
      {
        agent_id: 3,
        user_id: users.agent,
        ticket_id: draws.digits,
        category: 1,
        sub_category: 7,
        game_type: '4D',
        selected_position: 'ABCD',
        number: 4123,
        count: 2,
        amount: 0,
        '3d_id': '',
        '4d_id': '8',
        ticket_commission: 10,
        win_commission: 0,
        date: '2099-12-31',
      },
    ]);
    await db('kubera_prizeselection').insert([
      {
        user_id: users.plain,
        ticket_id: 0,
        draw_no: '',
        game_id: String(draws.kubera),
        game_type: 'kubera',
        selected_position: 'A',
        number: '3',
        count: 2,
        amount: '26.00',
        winning_amount: 0,
        created_at: '2099-12-31 10:00:00',
      },
      {
        user_id: users.agent,
        ticket_id: 0,
        draw_no: '',
        game_id: String(draws.kubera),
        game_type: 'kubera',
        selected_position: 'C',
        number: '5',
        count: 1,
        amount: '13.00',
        winning_amount: 0,
        created_at: '2099-12-31 10:00:00',
      },
      {
        user_id: users.agent,
        ticket_id: 0,
        draw_no: '',
        game_id: String(draws.kubera),
        game_type: 'kubera',
        selected_position: 'D',
        number: '0',
        count: 4,
        amount: '52.00',
        winning_amount: 0,
        created_at: '2099-12-31 10:00:00',
      },
    ]);

    adminToken = (await issueTokens({ type: 'admin', id: 1, role: 'super_admin' })).accessToken;
    customerToken = (await issueTokens({ type: 'customer', id: users.plain, role: 'customer' })).accessToken;
  });

  afterEach(() => setClock(null));

  afterAll(async () => {
    await cleanup();
    if (kuberaSourceAdded) {
      await db('api_result_sources').where({ draw_kind: 'kubera', sub_category_id: 2 }).delete();
    }
    if (agent3Before) await db('commission_earned').where('id', agent3Before.id).update(agent3Before);
    await db('api_refresh_tokens').where({ subject_type: 'admin', subject_id: '1' }).delete();
    await db.destroy();
  });

  it('allows admins only', async () => {
    expect(
      (await request(app).post(`/api/v1/admin/draws/${draws.digits}/result`).send({ winningNumber: '4123' })).status,
    ).toBe(401);
    expect((await api('post', `/draws/${draws.digits}/result`, { winningNumber: '4123' }, customerToken)).status).toBe(
      403,
    );
  });

  it('refuses a result before the draw time and malformed numbers', async () => {
    setClock(fixedClock('2099-12-31 13:00:00'));
    expect((await api('post', `/draws/${draws.digits}/result`, { winningNumber: '4123' })).body.error.code).toBe(
      'DRAW_NOT_FINISHED',
    );
    setClock(fixedClock('2099-12-31 13:10:00'));
    expect((await api('post', `/draws/${draws.digits}/result`, { winningNumber: '412' })).status).toBe(422);
  });

  it('declares a digit result and pays exactly like PHP', async () => {
    setClock(fixedClock('2099-12-31 13:10:00'));
    const res = await api('post', `/draws/${draws.digits}/result`, { winningNumber: '4123' });
    expect(res.status).toBe(201);
    expect(res.body.data.settlement).toMatchObject({
      totalWinnings: '232400.00', // 2300 + 230100
      totalAgentCommission: '250.00',
      winningLines: 7,
      winningUsers: 2,
    });
    expect((await amountOf(users.plain)).toFixed(2)).toBe('2800.00'); // 500 + 2300
    expect((await amountOf(users.agent)).toFixed(2)).toBe('230350.00'); // 500 + 230100 - 250

    const lines = await db('digits_prizeselection').where('ticket_id', draws.digits).orderBy('id');
    expect(lines.map((l) => l.winning_amount)).toEqual([
      '200.00',
      '1000.00',
      '0.00',
      '1000.00',
      '100.00',
      '30000.00',
      '100.00',
      '200000.00',
    ]);
    const earned = await db('agent_commission_earned').where('ticket_id', draws.digits).orderBy('id');
    expect(earned.map((r) => r.win_commission)).toEqual(['50.00', '100.00']);
    const agent3 = await db('commission_earned').where('agent_id', 3).first();
    expect(
      money(agent3.commission_earned)
        .minus(agent3Before!.commission_earned as string)
        .toFixed(2),
    ).toBe('250.00');
    expect(await db('draw_results').where('game_name', String(draws.digits))).toHaveLength(1);
  });

  it('refuses a second declaration (PHP inserted a duplicate and paid again)', async () => {
    setClock(fixedClock('2099-12-31 13:10:00'));
    const res = await api('post', `/draws/${draws.digits}/result`, { winningNumber: '4123' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RESULT_EXISTS');
    expect((await amountOf(users.plain)).toFixed(2)).toBe('2800.00');
  });

  it('shows the result, payout and winners', async () => {
    const res = await api('get', `/draws/${draws.digits}/result?limit=3`);
    expect(res.body.data.result).toEqual({ winningNumber: '4123' });
    expect(res.body.data.settlement).toMatchObject({ status: 'settled', totalWinnings: '232400.00' });
    expect(res.body.data.winners[0]).toMatchObject({ winning_amount: '200000.00', user_id: users.agent });
    expect(res.body.meta).toMatchObject({ total: 7, limit: 3 });
  });

  it('corrects a result: reverses the old payout and pays the new winners', async () => {
    const res = await api('put', `/draws/${draws.digits}/result`, { winningNumber: '9993' });
    expect(res.status).toBe(200);
    expect(res.body.data.reversal).toMatchObject({ reversed: true, totalWinnings: '232400.00', usersAffected: 2 });
    // 9993 (last three 993): plain wins 2D AB=99 x3 = 3000, 3D 923 C tier 100, 4D 9993 ABCD 100000 = 103100;
    // agent wins 3D 123 C tier 100 (commission 10), 1D C=3 100, 4D 4123 x2 D tier 200 (commission 2 x 25) = 400 - 60.
    expect(res.body.data.settlement).toMatchObject({ totalWinnings: '103500.00', totalAgentCommission: '60.00' });
    expect((await amountOf(users.plain)).toFixed(2)).toBe('103600.00'); // 500 + 103100
    expect((await amountOf(users.agent)).toFixed(2)).toBe('840.00'); // 500 + 400 - 60
    const agent3 = await db('commission_earned').where('agent_id', 3).first();
    expect(
      money(agent3.commission_earned)
        .minus(agent3Before!.commission_earned as string)
        .toFixed(2),
    ).toBe('60.00');
    expect((await db('agent_commission_earned').where('ticket_id', draws.digits)).map((r) => r.win_commission)).toEqual(
      ['10.00', '25.00'],
    );
  });

  it('deletes a result and reverses its payout exactly (D7)', async () => {
    await db('users').where('id', users.agent).update({ amount: '50.00' }); // agent withdrew most of it meanwhile
    const res = await api('delete', `/draws/${draws.digits}/result`);
    expect(res.status).toBe(200);
    expect(res.body.data.reversal).toMatchObject({ reversed: true, usersAffected: 2 });
    expect(res.body.data.reversal.negativeBalances).toEqual([{ userId: users.agent, amount: '-290.00' }]);
    expect((await amountOf(users.plain)).toFixed(2)).toBe('500.00');
    expect(await db('draw_results').where('game_name', String(draws.digits))).toHaveLength(0);
    expect(
      (await db('digits_prizeselection').where('ticket_id', draws.digits)).every((l) => l.winning_amount === '0.00'),
    ).toBe(true);
    await db('users').where('id', users.agent).update({ amount: '500.00' });
  });

  it('declares, corrects and deletes again after a deletion', async () => {
    setClock(fixedClock('2099-12-31 13:10:00'));
    expect((await api('post', `/draws/${draws.digits}/result`, { winningNumber: '4123' })).status).toBe(201);
    expect((await amountOf(users.plain)).toFixed(2)).toBe('2800.00');
    expect((await api('delete', `/draws/${draws.digits}/result`)).body.data.reversal.reversed).toBe(true);
    expect((await amountOf(users.plain)).toFixed(2)).toBe('500.00');
  });

  it('handles results paid by the PHP system: no exact correction, delete like PHP', async () => {
    await db('draw_results').insert({
      game_name: String(draws.legacy),
      draw_date: '2099-12-31',
      winning_numbers: '4123',
    });
    await db('digits_prizeselection').where('ticket_id', draws.legacy).update({ winning_amount: 100 });
    const correct = await api('put', `/draws/${draws.legacy}/result`, { winningNumber: '1111' });
    expect(correct.body.error.code).toBe('LEGACY_SETTLEMENT');
    const removed = await api('delete', `/draws/${draws.legacy}/result`);
    expect(removed.body.data.reversal).toMatchObject({ reversed: false });
    expect((await db('digits_prizeselection').where('ticket_id', draws.legacy).first()).winning_amount).toBe('0.00');
  });

  it('lets only one of several parallel declarations through', async () => {
    setClock(fixedClock('2099-12-31 13:10:00'));
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api('post', `/draws/${draws.digits}/result`, { winningNumber: '4123' })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.body.error?.code === 'RESULT_EXISTS')).toHaveLength(4);
    expect((await amountOf(users.plain)).toFixed(2)).toBe('2800.00');
    await api('delete', `/draws/${draws.digits}/result`);
    expect((await amountOf(users.plain)).toFixed(2)).toBe('500.00');
  });

  it('declares, shows, corrects and deletes a Kubera result', async () => {
    const numbers = { A: '3', B: '6', C: '5', D: '6', E: '3', F: '3', G: '7', H: '1', I: '1', J: '2' };
    setClock(fixedClock('2099-12-31 10:19:00'));
    expect((await api('post', `/kubera-draws/${draws.kubera}/result`, { numbers })).body.error.code).toBe(
      'DRAW_NOT_FINISHED',
    );

    setClock(fixedClock('2099-12-31 10:25:00'));
    const declared = await api('post', `/kubera-draws/${draws.kubera}/result`, { numbers });
    expect(declared.status).toBe(201);
    expect(declared.body.data.settlement).toMatchObject({ totalWinnings: '300.00', totalAgentCommission: '10.00' });
    expect((await amountOf(users.plain)).toFixed(2)).toBe('700.00'); // 2 x 100
    expect((await amountOf(users.agent)).toFixed(2)).toBe('590.00'); // 100 - 10 commission
    expect((await api('get', `/kubera-draws/${draws.kubera}/result`)).body.data.result.numbers).toEqual(numbers);

    const corrected = await api('put', `/kubera-draws/${draws.kubera}/result`, { numbers: { ...numbers, D: '0' } });
    expect(corrected.body.data.settlement.totalWinnings).toBe('700.00'); // + agent D=0 x4 = 400
    expect((await amountOf(users.agent)).toFixed(2)).toBe('950.00'); // 500 + 500 - 50 commission (5 tickets x 10)

    const removed = await api('delete', `/kubera-draws/${draws.kubera}/result`);
    expect(removed.body.data.reversal.reversed).toBe(true);
    expect((await amountOf(users.plain)).toFixed(2)).toBe('500.00');
    expect((await amountOf(users.agent)).toFixed(2)).toBe('500.00');
  });
});
