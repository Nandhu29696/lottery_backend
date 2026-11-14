import { describe, expect, it } from 'vitest';
import { money } from '../../src/common/money.js';
import type {
  AgentCommisionRow,
  DigitsPrizeselectionRow,
  KuberaPrizeselectionRow,
  PriceSelections3dRow,
  PriceSelections4dRow,
} from '../../src/db/schema.generated.js';
import {
  phpInt,
  phpLooseEquals,
  planDigitSettlement,
  planKuberaSettlement,
  planStateSettlement,
} from '../../src/modules/results/settlement-engine.js';

let nextId = 1;
const line = (
  user: number,
  type: string,
  position: string,
  number: string,
  count: number,
  ids: { d3?: number; d4?: number } = {},
) =>
  ({
    id: nextId++,
    user_id: user,
    ticket_id: 1,
    draw_no: '',
    game_type: type,
    selected_position: position,
    number,
    count,
    amount: '13.00',
    winning_amount: '0.00',
    '3d_id': ids.d3 ?? null,
    '4d_id': ids.d4 ?? null,
    created_at: '',
  }) as DigitsPrizeselectionRow;

const price3d = { id: 9, win_amount_abc: '30000', win_amount_bc: '1000', win_amount_c: '100' } as PriceSelections3dRow;
const price4d = {
  id: 8,
  win_amount_abcd: '100000',
  win_amount_bcd: '10000',
  win_amount_cd: '1000',
  win_amount_d: '100',
} as PriceSelections4dRow;
const rule3d = {
  id: 8,
  agent_id: 3,
  '1d_win_com': '2',
  '2d_win_com': '2',
  '3d_price_selection_id': 9,
  '4d_price_selection_id': 0,
  win_amount_abc_com: 50,
  win_amount_bc_com: 25,
  win_amount_c_com: 10,
} as AgentCommisionRow;
const rule4d = {
  id: 10,
  agent_id: 3,
  '1d_win_com': '2',
  '2d_win_com': '2',
  '3d_price_selection_id': 0,
  '4d_price_selection_id': 8,
  win_amount_abcd_com: 100,
  win_amount_bcd_com: 75,
  win_amount_cd_com: 50,
  win_amount_d_com: 25,
} as AgentCommisionRow;

const base = {
  amount1D: '100',
  amount2D: '1000',
  prices3d: new Map([[9, price3d]]),
  prices4d: new Map([[8, price4d]]),
  userAgents: new Map([
    [1, 0],
    [2, 3],
  ]),
  agentRules: new Map([[3, [rule3d, rule4d]]]),
  payWinCommission1D2D: false,
};

describe('PHP helpers', () => {
  it('casts like PHP (int)', () => {
    expect(phpInt('1500.75').toNumber()).toBe(1500);
    expect(phpInt('').toNumber()).toBe(0);
  });
  it('compares like PHP 7 loose ==', () => {
    expect(phpLooseEquals('5', '05')).toBe(true);
    expect(phpLooseEquals('12', '12')).toBe(true);
    expect(phpLooseEquals('1', '')).toBe(false);
    expect(phpLooseEquals('id', '')).toBe(false);
  });
});

describe('digit settlement (PHP process_3d_winner)', () => {
  it('pays 1D/2D on the last three digits and 3D/4D by tier', () => {
    const lines = [
      line(1, '1D', 'A', '1', 2), // A = 1 -> 2 x 100
      line(1, '1D', 'A', '2', 1), // loses
      line(1, '2D', 'BC', '23', 1), // 1000
      line(1, '2D', 'AB', '99', 3), // loses
      line(1, '3D', 'ABC', '923', 1, { d3: 9 }), // BC tier 1000
      line(1, '3D', 'ABC', '993', 1, { d3: 9 }), // C tier 100
      line(1, '4D', 'ABCD', '9993', 1, { d4: 8 }), // D tier 100
      line(1, '4D', 'ABCD', '9123', 1, { d4: 8 }), // BCD tier 10000
    ];
    const plan = planDigitSettlement({ ...base, winningNumber: '4123', lines });
    expect([...plan.lineWinnings.values()].map((m) => m.toNumber())).toEqual([200, 1000, 1000, 100, 100, 10000]);
    expect(plan.credits.get(1)).toMatchObject({ agentId: 0 });
    expect(plan.credits.get(1)!.winnings.toNumber()).toBe(12400);
    expect(plan.credits.get(1)!.commission.toNumber()).toBe(0);
  });

  it('uses PHP loose comparison for 2D ("5" matches "05")', () => {
    const plan = planDigitSettlement({ ...base, winningNumber: '4105', lines: [line(1, '2D', 'BC', '5', 1)] });
    expect(plan.credits.get(1)!.winnings.toNumber()).toBe(1000);
  });

  it('deducts 3D/4D agent win commission from the customer, never 1D/2D (PHP bug D16)', () => {
    const lines = [
      line(2, '3D', 'ABC', '123', 1, { d3: 9 }), // 30000, commission 50
      line(2, '1D', 'C', '3', 1), // 100, no commission in PHP
      line(2, '4D', 'ABCD', '4123', 2, { d4: 8 }), // 200000, commission 2 x 100
    ];
    const plan = planDigitSettlement({ ...base, winningNumber: '4123', lines });
    const credit = plan.credits.get(2)!;
    expect(credit.winnings.toNumber()).toBe(230100);
    expect(credit.commission.toNumber()).toBe(250);
    expect(
      plan.winCommissionUpdates.map((u) => [u.position, u.number, u.priceColumn, u.priceId, u.rate.toNumber()]),
    ).toEqual([
      ['ABC', '123', '3d_id', 9, 50],
      ['ABCD', '4123', '4d_id', 8, 100],
    ]);
  });

  it('pays 1D/2D agent win commission only when the D16 fix is switched on', () => {
    const plan = planDigitSettlement({
      ...base,
      payWinCommission1D2D: true,
      winningNumber: '4123',
      lines: [line(2, '1D', 'C', '3', 3)],
    });
    expect(plan.credits.get(2)!.commission.toNumber()).toBe(6); // 3 x 1d_win_com 2
  });

  it('charges agent commission from the rule even if the price row is gone (PHP)', () => {
    const plan = planDigitSettlement({
      ...base,
      prices3d: new Map(),
      winningNumber: '4123',
      lines: [line(2, '3D', 'ABC', '123', 1, { d3: 9 })],
    });
    expect(plan.credits.get(2)!.winnings.toNumber()).toBe(0);
    expect(plan.credits.get(2)!.commission.toNumber()).toBe(50);
  });

  it('marks winning lines of deleted users but credits nobody', () => {
    const plan = planDigitSettlement({ ...base, winningNumber: '4123', lines: [line(99, '1D', 'A', '1', 1)] });
    expect(plan.lineWinnings.size).toBe(1);
    expect(plan.credits.size).toBe(0);
  });
});

describe('state settlement (PHP process_state_winner)', () => {
  it('pays twice the stake when the last N digits match', () => {
    const lines = [line(1, 'State Lottery', '2D', '23', 0), line(1, 'State Lottery', '3D', '999', 0)];
    lines[0]!.amount = '30';
    const plan = planStateSettlement('4123', lines, new Set([1]));
    expect(plan.credits.get(1)!.winnings.toNumber()).toBe(60);
  });
});

describe('Kubera settlement (PHP process_kubera_winner)', () => {
  const kline = (id: number, user: number, position: string, number: string, count: number) =>
    ({
      id,
      user_id: user,
      game_id: '1',
      game_type: 'kubera',
      selected_position: position,
      number,
      count,
      amount: '0',
      winning_amount: '0',
    }) as unknown as KuberaPrizeselectionRow;

  it('pays count x win amount per matching position and deducts agent commission', () => {
    const plan = planKuberaSettlement({
      numbers: { A: '3', B: '6', C: '5', D: '6', E: '3', F: '3', G: '7', H: '1', I: '1', J: '2' },
      lines: [kline(1, 1, 'A', '3', 2), kline(2, 1, 'B', '1', 5), kline(3, 2, 'C', '5', 1)],
      winAmount: '100.00',
      userAgents: new Map([
        [1, 0],
        [2, 3],
      ]),
      agentWinCommission: new Map([[3, money('10.00')]]),
    });
    expect(plan.credits.get(1)!.winnings.toNumber()).toBe(200);
    expect(plan.credits.get(2)!.winnings.toNumber()).toBe(100);
    expect(plan.credits.get(2)!.commission.toNumber()).toBe(10);
    expect(plan.lineWinnings.has(2)).toBe(false);
  });
});
