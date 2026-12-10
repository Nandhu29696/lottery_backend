import { describe, expect, it } from 'vitest';
import {
  digitPriceMargin,
  digitPricePair,
  digitTicketCommission,
  type DigitPricing,
} from '../../src/modules/orders/digit-pricing.js';

// Owner 2026-12-10: the commission report shows the price margin (agent price − admin price)
// apart from the commission rate; together they are the ticket commission PHP stores.
const row = (id: number, typeName: string, price: string) =>
  ({ id, type_name: typeName, ticket_price: price }) as never;

const pricing = (agentTable: boolean): DigitPricing =>
  ({
    agentId: 7,
    adminTable: { id: 1, agent_id: 0, '1D_price': '12', '2D_price': '12' },
    agentTable: agentTable ? { id: 2, agent_id: 7, '1D_price': '13', '2D_price': '12.50' } : undefined,
    admin3dByName: new Map([['3d diamond', row(10, '3d diamond', '70')]]),
    admin4dByName: new Map([['4d diamond', row(20, '4d diamond', '25')]]),
    agent3dById: agentTable ? new Map([[39, row(39, '3D  Diamond', '75')]]) : new Map(),
    agent4dById: agentTable ? new Map([[23, row(23, '4d diamond', '25')]]) : new Map(),
    sellable3d: new Map(),
    sellable4d: new Map(),
    rules: [
      {
        '1d_com': '2',
        '2d_com': '2',
        '3d_com': '10',
        '4d_com': '3',
        '3d_price_selection_id': 39,
        '4d_price_selection_id': 23,
      },
    ],
  }) as unknown as DigitPricing;

describe('digitPriceMargin', () => {
  it('is agent price − admin price per ticket (12 to the agent, 13 to the customer → 1)', () => {
    expect(digitPriceMargin(pricing(true), '1D', null).toFixed(2)).toBe('1.00');
    expect(digitPriceMargin(pricing(true), '2D', null).toFixed(2)).toBe('0.50');
    expect(digitPriceMargin(pricing(true), '3D', 39).toFixed(2)).toBe('5.00');
    expect(digitPriceMargin(pricing(true), '4D', 23).toFixed(2)).toBe('0.00');
  });

  it('is 0 when the agent has no own price table', () => {
    expect(digitPriceMargin(pricing(false), '1D', null).toFixed(2)).toBe('0.00');
    expect(digitPriceMargin(pricing(false), '3D', 39).toFixed(2)).toBe('0.00');
  });

  it('with the commission rate makes up the stored ticket commission', () => {
    const p = pricing(true);
    for (const [type, priceId, rate] of [
      ['1D', null, '2'],
      ['2D', null, '2'],
      ['3D', 39, '10'],
      ['4D', 23, '3'],
    ] as const) {
      const count = 4;
      const total = digitTicketCommission(p, type, count, priceId);
      const margin = digitPriceMargin(p, type, priceId).times(count);
      expect(total.minus(margin).toFixed(2)).toBe((Number(rate) * count).toFixed(2));
    }
  });
});

describe('digitPricePair', () => {
  const pair = (p: DigitPricing, type: string, id: number | null) => {
    const { ours, agent } = digitPricePair(p, type, id);
    return [ours?.toFixed(2) ?? null, agent?.toFixed(2) ?? null];
  };

  it('gives our price and the agent price; agent − ours = the margin', () => {
    expect(pair(pricing(true), '1D', null)).toEqual(['12.00', '13.00']);
    expect(pair(pricing(true), '2D', null)).toEqual(['12.00', '12.50']);
    expect(pair(pricing(true), '3D', 39)).toEqual(['70.00', '75.00']);
    expect(pair(pricing(true), '4D', 23)).toEqual(['25.00', '25.00']);
    for (const [type, id] of [
      ['1D', null],
      ['2D', null],
      ['3D', 39],
      ['4D', 23],
    ] as const) {
      const { ours, agent } = digitPricePair(pricing(true), type, id);
      expect(agent!.minus(ours!).toFixed(2)).toBe(digitPriceMargin(pricing(true), type, id).toFixed(2));
    }
  });

  it('shows the same price twice when the agent sells from our list', () => {
    expect(pair(pricing(false), '1D', null)).toEqual(['12.00', '12.00']);
    expect(pair(pricing(false), '3D', 10)).toEqual(['70.00', '70.00']);
  });

  it('has no our price when our list has no matching tier (whole price is margin, as PHP)', () => {
    const p = pricing(true);
    p.agent3dById.set(40, row(40, '', '80') as never);
    expect(pair(p, '3D', 40)).toEqual([null, '80.00']);
    expect(digitPriceMargin(p, '3D', 40).toFixed(2)).toBe('80.00');
  });
});
